import type {
  QueryLogEntry, NewQueryLogEntry, QueryLogKind, QueryLogGrade, QueryLogPlan,
  QueryLogQuery, QueryLogPage, QueryLogFilter, QueryLogStats, QueryLogOrigin,
} from '../shared/types'
import { storeDb } from './scripts/store'

const DEFAULT_LIMIT = 5000
const DAY_MS = 24 * 60 * 60 * 1000
const RETENTION_KEY = 'queryLog.retentionDays'
export const RETENTION_OPTIONS = [30, 90, 180, 365, 0] as const   // 0 = forever
const DEFAULT_RETENTION = 90

let currentSessionId = 0
let pushFn: ((entry: QueryLogEntry) => void) | null = null
let updateFn: ((entry: QueryLogEntry) => void) | null = null

// Per-connection transaction state
const txState = new Map<string, boolean>()

export function setPushFn(fn: (entry: QueryLogEntry) => void): void {
  pushFn = fn
}

export function setUpdateFn(fn: (entry: QueryLogEntry) => void): void {
  updateFn = fn
}

export function isTx(connectionId: string): boolean {
  return txState.get(connectionId) ?? false
}

export function trackTx(connectionId: string, sql: string): void {
  const first = sql.trim().toUpperCase().match(/^\S+/)?.[0] ?? ''
  if (first === 'START' || first === 'BEGIN') {
    txState.set(connectionId, true)
  } else if (first === 'COMMIT' || first === 'ROLLBACK') {
    txState.delete(connectionId)
  }
}

export function deriveKind(sql: string): QueryLogKind {
  const first = sql.trim().toUpperCase().match(/^\S+/)?.[0] ?? ''
  if (first === 'SELECT') return 'SELECT'
  if (first === 'UPDATE') return 'UPDATE'
  if (first === 'INSERT') return 'INSERT'
  if (first === 'DELETE') return 'DELETE'
  if (first === 'EXPLAIN') return 'EXPLAIN'
  if (first === 'START' || first === 'BEGIN' || first === 'COMMIT' || first === 'ROLLBACK' || first === 'SAVEPOINT') return 'BEGIN'
  if (['ALTER', 'CREATE', 'DROP', 'TRUNCATE', 'RENAME', 'COMMENT', 'GRANT', 'REVOKE', 'SHOW', 'DESCRIBE', 'DESC', 'USE'].includes(first)) return 'DDL'
  if (first === 'WITH') return 'SELECT'
  if (first === '--') return 'CONNECT'
  return 'OTHER'
}

export function computeGrade(
  durationMs: number | null,
  plan?: QueryLogPlan,
  kind?: QueryLogKind
): QueryLogGrade {
  if (kind === 'CONNECT' || kind === 'BEGIN' || kind === 'EXPLAIN' || kind === 'EXPORT') return '?'
  if (durationMs === null) return '?'

  if (plan) {
    if (plan.scan === 'full' && plan.rows > 50000) return 'F'
    if (plan.scan === 'full' && plan.rows > 5000) return 'D'
    if (plan.scan === 'full') return 'C'
    if (durationMs > 2000) return 'D'
    if (durationMs > 500) return 'C'
    if (durationMs > 50) return 'B'
    return 'A'
  }

  // Duration-only (no EXPLAIN data yet)
  if (durationMs > 5000) return 'F'
  if (durationMs > 2000) return 'D'
  if (durationMs > 500) return 'C'
  if (durationMs > 50) return 'B'
  return 'A'
}

export function computeHints(
  sql: string,
  kind: QueryLogKind,
  durationMs: number | null,
  rowCount: number | null,
  plan?: QueryLogPlan
): string[] {
  const hints: string[] = []
  const upper = sql.toUpperCase()

  const hasWhere     = /\bWHERE\b/.test(upper)
  const hasLimit     = /\bLIMIT\b/.test(upper)
  const hasAggregate = /\b(COUNT|SUM|AVG|MAX|MIN)\s*\(/.test(upper)
  const noDataKind   = (k: QueryLogKind) =>
    k === 'DDL' || k === 'BEGIN' || k === 'CONNECT' || k === 'EXPLAIN' || k === 'OTHER'

  // UPDATE/DELETE without WHERE — always valid warning
  if ((kind === 'UPDATE' || kind === 'DELETE') && !hasWhere) {
    hints.push('Запрос без WHERE — будут затронуты все строки таблицы!')
  }

  // SELECT returned 0 rows — not relevant for aggregates (COUNT(*) = 0 is meaningful)
  if (kind === 'SELECT' && rowCount === 0 && !hasAggregate) {
    hints.push('Запрос не вернул строк — проверьте условия фильтрации')
  }

  if (plan) {
    // Full scan hints — several cases where it's not actionable
    if (plan.scan === 'full') {
      if (plan.rows < 1000) {
        // Small table: full scan is fine, index would add overhead
      } else if (!hasWhere && hasLimit) {
        // No filter + LIMIT: engine reads rows in storage order — no index can help here
      } else {
        hints.push('Полный перебор таблицы — рассмотрите добавление индекса')
      }
    }

    // High checked/returned ratio — meaningless when LIMIT distorts it or aggregates collapse rows
    if (
      rowCount !== null && rowCount > 0 &&
      plan.rows > 0 && plan.rows / rowCount > 100 &&
      !hasLimit && !hasAggregate
    ) {
      hints.push('Высокое соотношение проверенных/возвращённых строк — возможен лишний JOIN или отсутствует индекс')
    }
  } else if (durationMs !== null && durationMs > 500 && !noDataKind(kind)) {
    hints.push('Запустите EXPLAIN для полного анализа производительности')
  }

  // Slow query — not applicable to DDL (ALTER TABLE is slow by nature)
  if (durationMs !== null && durationMs > 2000 && !noDataKind(kind)) {
    hints.push('Медленный запрос (> 2 с) — рассмотрите кэширование или оптимизацию')
  }

  // LIKE with leading wildcard — cannot use B-tree index
  if (/\bLIKE\s*'%[^']+/.test(upper)) {
    hints.push("LIKE с ведущим % не использует индекс — рассмотрите полнотекстовый поиск (FULLTEXT)")
  }

  // Large OFFSET — inefficient keyset pagination
  const offsetMatch = /\bOFFSET\s+(\d+)/.exec(upper)
  if (offsetMatch) {
    const offset = parseInt(offsetMatch[1], 10)
    if (offset > 1000) {
      hints.push(`Большой OFFSET (${offset.toLocaleString('ru-RU')}) замедляет выборку — используйте cursor-based pagination`)
    }
  }

  return hints
}

// ── Persistence (SQLite: log_sessions + query_log in dbstudio.db) ─────────────

interface LogRow {
  id: number; session_id: number | null; ran_at: number; sql: string
  connection_id: string | null; database: string | null; duration_ms: number | null
  error: string | null; row_count: number | null; kind: string | null; status: string
  source_label: string; script_id: string | null; user: string | null; tx: number
  grade: string; hints: string; plan: string | null; export: string | null; origin: string
}

function parseJson<T>(s: string | null, fallback: T): T {
  if (s == null) return fallback
  try { return JSON.parse(s) as T } catch { return fallback }
}

function fromRow(r: LogRow): QueryLogEntry {
  return {
    id: r.id, sessionId: r.session_id, ranAt: r.ran_at, sql: r.sql,
    connectionId: r.connection_id, database: r.database, durationMs: r.duration_ms,
    error: r.error, rowCount: r.row_count,
    kind: (r.kind ?? deriveKind(r.sql)) as QueryLogEntry['kind'], status: r.status as QueryLogEntry['status'],
    sourceLabel: r.source_label, scriptId: r.script_id ?? undefined, user: r.user, tx: r.tx === 1,
    grade: r.grade as QueryLogGrade, hints: parseJson<string[]>(r.hints, []),
    plan: parseJson<QueryLogPlan | undefined>(r.plan, undefined),
    export: parseJson<QueryLogEntry['export']>(r.export, undefined),
    origin: (r.origin ?? 'user') as QueryLogOrigin,
  }
}

/** Starts a new log session for this app launch and applies the retention policy. */
export function startLogSession(appVersion: string): void {
  try {
    const d = storeDb()
    backfillKinds()
    ensureRetentionDefault()
    currentSessionId = Number(d.prepare('INSERT INTO log_sessions (started_at, app_version) VALUES (?, ?)')
      .run(Date.now(), appVersion).lastInsertRowid)
    purgeExpired()
  } catch (err) {
    console.error('[queryLog] failed to start session:', err)
  }
}

// Rows carried over from the History table have no kind yet; classify them once
// so SQL-side filters (e.g. "writes") see them
function backfillKinds(): void {
  const d = storeDb()
  const rows = d.prepare('SELECT id, sql FROM query_log WHERE kind IS NULL').all() as { id: number; sql: string }[]
  if (rows.length === 0) return
  const upd = d.prepare('UPDATE query_log SET kind = ? WHERE id = ?')
  d.transaction(() => { for (const r of rows) upd.run(deriveKind(r.sql), r.id) })()
}

// Decided once and stored: users who already have history keep it ("forever"),
// fresh installs start with 90 days. Afterwards only the user changes it.
function ensureRetentionDefault(): void {
  const d = storeDb()
  if (d.prepare('SELECT 1 FROM app_settings WHERE key = ?').get(RETENTION_KEY)) return
  const hasHistory = !!d.prepare('SELECT 1 FROM query_log LIMIT 1').get()
  d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(RETENTION_KEY, String(hasHistory ? 0 : DEFAULT_RETENTION))
}

export function getCurrentSessionId(): number {
  return currentSessionId
}

// Logging must never break the query that is being logged
export function logEntry(entry: NewQueryLogEntry): QueryLogEntry {
  let id = -Date.now()
  try {
    id = Number(storeDb().prepare(`
      INSERT INTO query_log (session_id, ran_at, sql, connection_id, database, duration_ms, error, row_count,
        kind, status, source_label, script_id, user, tx, grade, hints, plan, export, origin)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      // duration_ms is NOT NULL in the table inherited from History
      currentSessionId, entry.ranAt, entry.sql, entry.connectionId, entry.database, entry.durationMs ?? 0,
      entry.error, entry.rowCount, entry.kind, entry.status, entry.sourceLabel, entry.scriptId ?? null,
      entry.user, entry.tx ? 1 : 0, entry.grade, JSON.stringify(entry.hints ?? []),
      entry.plan ? JSON.stringify(entry.plan) : null, entry.export ? JSON.stringify(entry.export) : null,
      entry.origin ?? 'user',
    ).lastInsertRowid)
  } catch (err) {
    console.error('[queryLog] failed to persist entry:', err)
  }
  const e: QueryLogEntry = { ...entry, id, sessionId: currentSessionId }
  pushFn?.(e)
  return e
}

export function getEntry(id: number): QueryLogEntry | null {
  const row = storeDb().prepare('SELECT * FROM query_log WHERE id = ?').get(id) as LogRow | undefined
  return row ? fromRow(row) : null
}

/** Only the fields EXPLAIN fills in later can be patched. */
export function updateEntry(id: number, patch: Pick<Partial<QueryLogEntry>, 'plan' | 'grade' | 'hints'>): QueryLogEntry | null {
  const cur = getEntry(id)
  if (!cur) return null
  const next = { ...cur, ...patch }
  storeDb().prepare('UPDATE query_log SET plan = ?, grade = ?, hints = ? WHERE id = ?')
    .run(next.plan ? JSON.stringify(next.plan) : null, next.grade, JSON.stringify(next.hints ?? []), id)
  updateFn?.(next)
  return next
}

const FILTER_SQL: Record<QueryLogFilter, string> = {
  all: '1',
  errors: "status IN ('error', 'cancelled')",
  slow: "status = 'slow'",
  writes: "kind IN ('UPDATE', 'INSERT', 'DELETE', 'DDL')",
  mine: "origin = 'user'",
}

function periodWhere(q: { from?: number; to?: number; search?: string }): { sql: string; params: unknown[] } {
  const parts: string[] = []
  const params: unknown[] = []
  if (q.from != null) { parts.push('ran_at >= ?'); params.push(q.from) }
  if (q.to != null) { parts.push('ran_at < ?'); params.push(q.to) }
  if (q.search?.trim()) {
    const like = `%${q.search.trim().replace(/[\\%_]/g, (c) => '\\' + c)}%`
    parts.push("(sql LIKE ? ESCAPE '\\' OR source_label LIKE ? ESCAPE '\\')")
    params.push(like, like)
  }
  return { sql: parts.length ? parts.join(' AND ') : '1', params }
}

export function queryEntries(q: QueryLogQuery): QueryLogPage {
  const d = storeDb()
  const base = periodWhere(q)
  const filter = FILTER_SQL[q.filter ?? 'all']
  const limit = Math.max(1, Math.min(q.limit ?? DEFAULT_LIMIT, 20000))

  const rows = d.prepare(`SELECT * FROM query_log WHERE ${base.sql} AND ${filter} ORDER BY ran_at DESC, id DESC LIMIT ?`)
    .all(...base.params, limit) as LogRow[]

  const c = d.prepare(`
    SELECT COUNT(*) AS n_all,
      SUM(CASE WHEN ${FILTER_SQL.errors} THEN 1 ELSE 0 END) AS n_errors,
      SUM(CASE WHEN ${FILTER_SQL.slow}   THEN 1 ELSE 0 END) AS n_slow,
      SUM(CASE WHEN ${FILTER_SQL.writes} THEN 1 ELSE 0 END) AS n_writes,
      SUM(CASE WHEN ${FILTER_SQL.mine}   THEN 1 ELSE 0 END) AS n_mine
    FROM query_log WHERE ${base.sql}
  `).get(...base.params) as { n_all: number; n_errors: number | null; n_slow: number | null; n_writes: number | null; n_mine: number | null }
  const counts = { all: c.n_all, mine: c.n_mine ?? 0, errors: c.n_errors ?? 0, slow: c.n_slow ?? 0, writes: c.n_writes ?? 0 }

  const entries = rows.reverse().map(fromRow)
  const sessionIds = [...new Set([currentSessionId, ...entries.map((e) => e.sessionId)])].filter((id): id is number => id != null)
  const sessions = sessionIds.length
    ? (d.prepare(`SELECT id, started_at FROM log_sessions WHERE id IN (${sessionIds.map(() => '?').join(',')})`)
        .all(...sessionIds) as { id: number; started_at: number }[]).map((s) => ({ id: s.id, startedAt: s.started_at }))
    : []

  return { entries, total: counts[q.filter ?? 'all'], counts, currentSessionId, sessions }
}

export function deleteEntry(id: number): boolean {
  return storeDb().prepare('DELETE FROM query_log WHERE id = ?').run(id).changes > 0
}

export function countRange(from?: number, to?: number): number {
  const w = periodWhere({ from, to })
  return (storeDb().prepare(`SELECT COUNT(*) AS n FROM query_log WHERE ${w.sql}`).get(...w.params) as { n: number }).n
}

/** Deletes entries in [from, to); no bounds = everything. Returns the number removed. */
export function deleteRange(from?: number, to?: number): number {
  const w = periodWhere({ from, to })
  const n = storeDb().prepare(`DELETE FROM query_log WHERE ${w.sql}`).run(...w.params).changes
  dropEmptySessions()
  return n
}

function dropEmptySessions(): void {
  storeDb().prepare(`
    DELETE FROM log_sessions
    WHERE id <> ? AND NOT EXISTS (SELECT 1 FROM query_log q WHERE q.session_id = log_sessions.id)
  `).run(currentSessionId)
}

export function getRetentionDays(): number {
  const row = storeDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(RETENTION_KEY) as { value: string } | undefined
  const n = row ? Number(row.value) : DEFAULT_RETENTION
  return (RETENTION_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_RETENTION
}

export function setRetentionDays(days: number): void {
  if (!(RETENTION_OPTIONS as readonly number[]).includes(days)) throw new Error(`Unsupported retention: ${days}`)
  storeDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(RETENTION_KEY, String(days))
  purgeExpired()
}

function purgeExpired(): void {
  const days = getRetentionDays()
  if (days > 0) deleteRange(undefined, Date.now() - days * DAY_MS)
}

export function getStats(): QueryLogStats {
  const d = storeDb()
  const r = d.prepare('SELECT COUNT(*) AS n, MIN(ran_at) AS oldest FROM query_log').get() as { n: number; oldest: number | null }
  const s = d.prepare('SELECT COUNT(DISTINCT session_id) AS n FROM query_log').get() as { n: number }
  return { entries: r.n, sessions: s.n, oldest: r.oldest, retentionDays: getRetentionDays() }
}
