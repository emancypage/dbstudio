import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { withAlpha } from '@renderer/lib/theme'
import type { QueryLogEntry, QueryLogKind, QueryLogStatus, QueryLogGrade, QueryLogPlan, ExportLogInfo, QueryLogFilter } from '@shared/types'
import { runExport } from '@renderer/lib/exportRunner'
import { useToast } from '@renderer/context/ToastContext'
import TypedConfirmModal from '@renderer/components/common/TypedConfirmModal'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  const ms = String(d.getMilliseconds()).padStart(3, '0')
  return `${h}:${m}:${s}.${ms}`
}

function fmtTimeShort(ts: number): string {
  const d = new Date(ts)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function fmtDur(ms: number | null, t: (key: string, opts?: Record<string, unknown>) => string): string {
  if (ms === null || ms === 0) return '—'
  if (ms < 1000) return `${ms} ${t('results.ms')}`
  return t('queryLog.sec', { n: (ms / 1000).toFixed(2) })
}

function sessionDuration(startedAt: number | undefined, t: (key: string, opts?: Record<string, unknown>) => string): string {
  if (!startedAt) return t('queryLog.sessionZero')
  const ms = Date.now() - startedAt
  const minutes = Math.floor(ms / 60000)
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return t('queryLog.sessionHoursAndMins', { h: hours, m: minutes % 60 })
  return t('queryLog.sessionMins', { m: minutes })
}

// ─── Kind chip ────────────────────────────────────────────────────────────────

const KIND_STYLE: Record<QueryLogKind, { bg: string; fg: string }> = {
  SELECT:  { bg: 'color-mix(in srgb, var(--c-teal) 9.4%, transparent)', fg: 'var(--c-teal)' },
  UPDATE:  { bg: 'color-mix(in srgb, var(--c-purple) 9.4%, transparent)', fg: 'var(--c-purple)' },
  INSERT:  { bg: 'color-mix(in srgb, var(--c-blue) 9.4%, transparent)', fg: 'var(--c-blue)' },
  DELETE:  { bg: 'color-mix(in srgb, var(--c-red) 9.4%, transparent)', fg: 'var(--c-red)' },
  DDL:     { bg: 'color-mix(in srgb, var(--c-amber) 9.4%, transparent)', fg: 'var(--c-amber)' },
  EXPLAIN: { bg: 'color-mix(in srgb, var(--c-gold) 9.4%, transparent)', fg: 'var(--c-gold)' },
  BEGIN:   { bg: '#ffffff0a', fg: 'var(--g-666666)' },
  CONNECT: { bg: '#ffffff0a', fg: 'var(--g-666666)' },
  EXPORT:  { bg: 'color-mix(in srgb, var(--c-cyan) 9.4%, transparent)', fg: 'var(--c-cyan)' },
  OTHER:   { bg: '#ffffff0a', fg: 'var(--g-666666)' },
}

function KindChip({ kind }: { kind: QueryLogKind }) {
  const { bg, fg } = KIND_STYLE[kind] ?? KIND_STYLE.OTHER
  return (
    <span style={{ background: bg, color: fg }}
      className="shrink-0 px-[5px] py-[1px] rounded text-[9px] font-bold tracking-wider">
      {kind}
    </span>
  )
}

// ─── Status badge ──────────────────────────────────────────────────────────────

const STATUS_COLOR: Record<QueryLogStatus, string> = {
  ok: 'var(--c-teal)',
  slow: 'var(--c-amber)',
  error: 'var(--c-red)',
  cancelled: 'var(--g-666666)',
}
const STATUS_LABEL: Record<QueryLogStatus, string> = {
  ok: 'OK', slow: 'SLOW', error: 'ERROR', cancelled: 'CANCELLED',
}

function StatusBadge({ status }: { status: QueryLogStatus }) {
  const c = STATUS_COLOR[status]
  return (
    <span className="inline-flex items-center gap-1.5 px-[7px] py-[2px] rounded text-[10px] font-semibold tracking-wider"
      style={{ background: withAlpha(c, 9), color: c }}>
      <span className="w-[6px] h-[6px] rounded-full shrink-0" style={{ background: c }} />
      {STATUS_LABEL[status]}
    </span>
  )
}

// ─── Grade badge ──────────────────────────────────────────────────────────────

const GRADE_STYLE: Record<QueryLogGrade, { bg: string; fg: string; labelKey: string }> = {
  A: { bg: 'color-mix(in srgb, var(--c-teal) 9.4%, transparent)', fg: 'var(--c-teal)', labelKey: 'queryLog.gradeA' },
  B: { bg: 'color-mix(in srgb, var(--c-blue) 9.4%, transparent)', fg: 'var(--c-blue)', labelKey: 'queryLog.gradeB' },
  C: { bg: 'color-mix(in srgb, var(--c-amber) 9.4%, transparent)', fg: 'var(--c-amber)', labelKey: 'queryLog.gradeC' },
  D: { bg: 'color-mix(in srgb, var(--c-red) 9.4%, transparent)', fg: 'var(--c-red)', labelKey: 'queryLog.gradeD' },
  F: { bg: 'color-mix(in srgb, var(--c-red) 18.8%, transparent)', fg: 'var(--c-red)', labelKey: 'queryLog.gradeF' },
  '?': { bg: '#ffffff0a', fg: 'var(--g-666666)', labelKey: 'queryLog.gradeUnknown' },
}

function GradeBadge({ grade }: { grade: QueryLogGrade }) {
  const { t } = useTranslation()
  const { bg, fg, labelKey } = GRADE_STYLE[grade]
  return (
    <span className="inline-flex items-center gap-1.5 px-[7px] py-[2px] rounded text-[10px] font-bold"
      style={{ background: bg, color: fg, border: `1px solid ${withAlpha(fg, 20)}` }}>
      <span className="text-[13px] leading-none">{grade}</span>
      <span className="font-normal text-[9px] tracking-wider uppercase">{t(labelKey as any)}</span>
    </span>
  )
}

// ─── Row SQL preview (first word colored by kind) ────────────────────────────

function SqlRowPreview({ sql, kind }: { sql: string; kind: QueryLogKind }) {
  const flat = sql.replace(/\s+/g, ' ').trim()
  const spaceIdx = flat.indexOf(' ')
  const first = spaceIdx >= 0 ? flat.slice(0, spaceIdx) : flat
  const rest = spaceIdx >= 0 ? flat.slice(spaceIdx, 160) : ''
  const { fg } = KIND_STYLE[kind] ?? KIND_STYLE.OTHER
  return (
    <>
      <span style={{ color: fg, fontWeight: 700 }}>{first}</span>
      <span style={{ color: 'var(--g-c0c0c0)' }}>{rest}</span>
    </>
  )
}

// ─── SQL syntax highlight ─────────────────────────────────────────────────────

const KW = new Set([
  'SELECT','FROM','WHERE','UPDATE','SET','INSERT','INTO','VALUES','DELETE','JOIN','LEFT','RIGHT',
  'INNER','OUTER','ON','ORDER','BY','GROUP','LIMIT','HAVING','AND','OR','NOT','NULL','AS','IS',
  'IN','LIKE','EXPLAIN','ALTER','TABLE','ADD','COLUMN','VARCHAR','DEFAULT','START','TRANSACTION',
  'COMMIT','ROLLBACK','SHOW','INDEX','COUNT','INTERVAL','NOW','DAY','DISTINCT','CASE','WHEN',
  'THEN','ELSE','END','CREATE','DROP','TRUNCATE','BETWEEN','EXISTS','UNION','ALL','TOP','OFFSET',
])

function SqlHighlight({ sql }: { sql: string }) {
  const parts: React.ReactNode[] = []
  const re = /(`[^`]+`|'[^']*'|"[^"]*"|\b\d+\b|--[^\n]*|\b[A-Za-z_]\w*\b|[(),;.*=<>!?]|\s+|.)/g
  let m: RegExpExecArray | null
  let key = 0
  while ((m = re.exec(sql)) !== null) {
    const t = m[0]
    let color = 'var(--g-d4d4d4)'
    if (/^`.*`$/.test(t) || /^"[^"]+"$/.test(t)) color = 'var(--c-sky)'
    else if (/^'.*'$/.test(t)) color = 'var(--c-orange)'
    else if (/^--/.test(t)) color = 'var(--c-comment)'
    else if (/^\d+$/.test(t)) color = 'var(--c-green)'
    else if (KW.has(t.toUpperCase())) color = 'var(--c-blue)'
    parts.push(<span key={key++} style={{ color }}>{t}</span>)
  }
  return <>{parts}</>
}

// ─── Plan timeline ─────────────────────────────────────────────────────────────

const SCAN_COLOR: Record<string, string> = {
  pk: 'var(--c-teal)', index: 'var(--c-teal)', range: 'var(--c-amber)', full: 'var(--c-red)', meta: 'var(--g-666666)',
}
const SCAN_LABEL: Record<string, string> = {
  pk: 'pk scan', index: 'index scan', range: 'range scan', full: 'full scan', meta: 'meta',
}

function PlanTimeline({ plan }: { plan: QueryLogPlan }) {
  const { t } = useTranslation()
  const scanColor = SCAN_COLOR[plan.scan] ?? 'var(--g-666666)'
  return (
    <div className="flex items-center gap-2 text-[10.5px] font-mono" style={{ color: 'var(--g-858585)' }}>
      <span className="text-[9px] uppercase tracking-wider font-sans font-medium" style={{ color: 'var(--g-555555)' }}>{t('queryLog.planLabel')}</span>
      <span style={{ color: 'var(--c-purple)' }}>parse</span>
      <span>→</span>
      <span style={{ color: 'var(--c-blue)' }}>plan</span>
      <span>→</span>
      <span style={{ color: scanColor }}>{SCAN_LABEL[plan.scan] ?? plan.scan}</span>
      <span>→</span>
      <span style={{ color: 'var(--g-d4d4d4)' }}>fetch · {plan.rows.toLocaleString()} {t('queryLog.rows')}</span>
      <div className="flex-1" />
      <span style={{ color: 'var(--g-555555)' }}>{t('queryLog.planCost')}</span>
      <span style={{ color: 'var(--c-teal)' }}>{plan.cost.toFixed(2)}</span>
    </div>
  )
}

// ─── Export details (EXPORT entries) ──────────────────────────────────────────

const SCOPE_KEY: Record<ExportLogInfo['scope'], string> = {
  selected: 'tableViewer.exportScopeSelected',
  filter: 'tableViewer.exportScopeFilter',
  table: 'tableViewer.exportScopeTable',
}

function ExportDetails({ entry, info }: { entry: QueryLogEntry; info: ExportLogInfo }) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const [repeating, setRepeating] = useState<number | null>(null)
  const canRepeat = info.repeatable && entry.connectionId !== null && repeating === null

  async function repeat() {
    if (!entry.connectionId) return
    // Offer the original path; the user can keep it (overwrite) or pick a new one
    const filePath = await window.api.files.saveDialog(info.filePath, info.format)
    if (!filePath) return
    setRepeating(0)
    try {
      const res = await runExport({
        connectionId: entry.connectionId,
        database: entry.database,
        sql: entry.sql,
        info: { format: info.format, scope: info.scope, table: info.table, dbType: info.dbType, repeatable: info.repeatable },
      }, filePath, { onProgress: setRepeating })
      showToast(t('tableViewer.exportDone', { count: res.rows.toLocaleString(), file: filePath.split(/[\\/]/).pop() ?? filePath }), {
        action: { label: t('tableViewer.exportShowFile'), onClick: () => { void window.api.files.reveal(filePath) } },
      })
    } catch (e) {
      showToast(t('tableViewer.exportFailed', { error: e instanceof Error ? e.message : String(e) }), { type: 'error' })
    } finally {
      setRepeating(null)
    }
  }

  const btn = 'flex items-center gap-1.5 px-2.5 py-[3px] rounded text-[10px] font-medium transition-opacity disabled:opacity-40 shrink-0'

  return (
    <div className="px-3.5 py-2.5 shrink-0 flex flex-col gap-2" style={{ borderBottom: '1px solid var(--g-333333)' }}>
      <div className="flex items-center gap-2 min-w-0">
        <span className="px-[5px] py-[1px] rounded text-[9px] font-bold tracking-wider shrink-0"
          style={{ background: 'color-mix(in srgb, var(--c-cyan) 9.4%, transparent)', color: 'var(--c-cyan)' }}>{info.format.toUpperCase()}</span>
        <span className="text-[11px] shrink-0" style={{ color: 'var(--g-d4d4d4)' }}>{t(SCOPE_KEY[info.scope] as any)}</span>
        <span className="text-[11px] shrink-0" style={{ color: 'var(--g-555555)' }}>·</span>
        <span className="text-[9px] uppercase tracking-wider shrink-0" style={{ color: 'var(--g-555555)' }}>{t('queryLog.exportFile')}</span>
        <span className="font-mono text-[11px] truncate min-w-0" style={{ color: 'var(--c-sky)' }} title={info.filePath}>{info.filePath}</span>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={() => void window.api.files.reveal(info.filePath)} className={btn}
          style={{ background: 'var(--g-2d2d2d)', border: '1px solid var(--g-444444)', color: 'var(--g-d4d4d4)' }}>
          {t('queryLog.exportShowFile')}
        </button>
        <button onClick={() => void repeat()} disabled={!canRepeat} className={`${btn} text-white hover:opacity-80`}
          style={{ background: '#0e7490' }}
          title={info.repeatable ? undefined : t('queryLog.exportNotRepeatable')}>
          {repeating !== null && (
            <span className="w-[9px] h-[9px] rounded-full border-[1.5px] border-white border-t-transparent animate-spin" />
          )}
          {repeating !== null ? repeating.toLocaleString() : t('queryLog.exportRepeat')}
        </button>
        {!info.repeatable && (
          <span className="text-[10px] truncate" style={{ color: 'var(--g-858585)' }}>{t('queryLog.exportNotRepeatable')}</span>
        )}
      </div>
    </div>
  )
}

// ─── Query detail pane ────────────────────────────────────────────────────────

function QueryDetail({
  entry, onOpenSql, onRunSql, onOpenScript, onExplain, explaining, onDelete,
}: {
  entry: QueryLogEntry
  onOpenSql?: (sql: string) => void
  onRunSql?: (sql: string) => void
  onOpenScript?: (scriptId: string) => void
  onExplain?: () => void
  explaining?: boolean
  onDelete?: () => void
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  function handleCopy() {
    navigator.clipboard.writeText(entry.sql)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const canExplain = entry.connectionId !== null
    && !entry.plan
    && !['EXPLAIN', 'CONNECT', 'BEGIN', 'EXPORT', 'OTHER'].includes(entry.kind ?? 'OTHER')

  const meta = [
    { label: t('queryLog.labelDuration'), value: fmtDur(entry.durationMs, t as (key: string, opts?: Record<string, unknown>) => string), color: entry.status === 'slow' ? 'var(--c-amber)' : 'var(--g-d4d4d4)', mono: true },
    { label: t('queryLog.labelRows'), value: entry.rowCount !== null ? entry.rowCount.toLocaleString() : '—', color: 'var(--g-d4d4d4)', mono: true },
    { label: t('queryLog.labelDatabase'), value: entry.database ?? '—', color: 'var(--c-teal)', mono: true },
    { label: t('queryLog.labelUser'), value: entry.user ?? '—', color: 'var(--c-purple)', mono: true },
    { label: t('queryLog.source'), value: entry.sourceLabel, color: 'var(--g-d4d4d4)', mono: false },
    { label: t('queryLog.labelTx'), value: entry.tx ? 'TX' : '—', color: (entry.tx ?? false) ? 'var(--c-purple)' : 'var(--g-555555)', mono: true },
    { label: t('queryLog.labelMethod'), value: entry.plan ? `${entry.plan.scan} scan` : '—', color: 'var(--g-d4d4d4)', mono: true },
    { label: t('queryLog.labelCost'), value: entry.plan ? entry.plan.cost.toFixed(2) : '—', color: 'var(--c-teal)', mono: true },
  ]

  return (
    <div className="flex flex-col h-full" style={{ background: 'var(--g-252526)' }}>
      {/* header */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 shrink-0" style={{ borderBottom: '1px solid var(--g-333333)' }}>
        <KindChip kind={entry.kind ?? 'OTHER'} />
        <StatusBadge status={entry.status ?? 'ok'} />
        <span className="font-mono text-[11px]" style={{ color: 'var(--g-858585)' }}>{fmtTime(entry.ranAt)}</span>
        <div className="flex-1" />
        {canExplain && (
          <button
            onClick={onExplain}
            disabled={explaining}
            className="flex items-center gap-1.5 px-2.5 py-[3px] rounded text-[10px] font-medium transition-opacity disabled:opacity-50"
            style={{ background: 'var(--g-2d2d2d)', border: '1px solid var(--g-444444)', color: 'var(--c-amber)' }}
          >
            {explaining ? (
              <span className="w-[9px] h-[9px] rounded-full border-[1.5px] border-[var(--c-amber)] border-t-transparent animate-spin" />
            ) : (
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.3"/>
                <path d="M6 5.5 L11 8 L6 10.5 Z" fill="currentColor"/>
              </svg>
            )}
            {t('queryLog.explain')}
          </button>
        )}
        {onOpenSql && (
          <button
            onClick={() => onOpenSql(entry.sql)}
            className="flex items-center gap-1.5 px-2.5 py-[3px] rounded text-[10px] font-medium text-white transition-opacity hover:opacity-80"
            style={{ background: '#0e7490' }}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
              <path d="M4 3 L13 8 L4 13 Z" fill="currentColor"/>
            </svg>
            {t('queryLog.openInEditor')}
          </button>
        )}
        {onRunSql && entry.kind !== 'EXPORT' && (
          <button
            onClick={() => onRunSql(entry.sql)}
            title={t('queryLog.runAgainHint')}
            className="flex items-center gap-1.5 px-2.5 py-[3px] rounded text-[10px] font-medium transition-opacity hover:opacity-80"
            style={{ background: 'var(--g-2d2d2d)', border: '1px solid var(--g-444444)', color: 'var(--c-teal)' }}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
              <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            {t('queryLog.runAgain')}
          </button>
        )}
        {onOpenScript && entry.scriptId && (
          <button
            onClick={() => onOpenScript(entry.scriptId!)}
            className="flex items-center gap-1.5 px-2.5 py-[3px] rounded text-[10px] font-medium transition-opacity hover:opacity-80"
            style={{ background: 'var(--g-2d2d2d)', border: '1px solid var(--g-444444)', color: 'var(--g-d4d4d4)' }}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
              <path d="M4 1.5h5.5L13 5v9.5H4z M9 1.5V5h4" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            </svg>
            {t('queryLog.openScript')}
          </button>
        )}
        {onDelete && entry.id > 0 && (
          <button
            onClick={onDelete}
            title={t('queryLog.deleteEntry')}
            className="w-[22px] h-[22px] flex items-center justify-center rounded transition-colors hover:bg-[color-mix(in_srgb,var(--c-red)_9.4%,transparent)]"
            style={{ border: '1px solid var(--g-444444)', color: 'var(--c-red)' }}
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
              <path d="M3 4H13M5 4V13H11V4M6 4V2H10V4" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            </svg>
          </button>
        )}
      </div>

      {/* metadata grid */}
      <div className="px-3.5 py-2.5 shrink-0 grid grid-cols-4 gap-x-4 gap-y-2.5" style={{ borderBottom: '1px solid var(--g-333333)' }}>
        {meta.map((f) => (
          <div key={f.label}>
            <div className="text-[9px] uppercase tracking-wider mb-[3px]" style={{ color: 'var(--g-555555)' }}>{f.label}</div>
            <div className="text-[12px] font-medium truncate" style={{ color: f.color, fontFamily: f.mono ? 'var(--mono, monospace)' : 'inherit' }}>
              {f.value}
            </div>
          </div>
        ))}
      </div>

      {entry.export && <ExportDetails entry={entry} info={entry.export} />}

      {/* SQL block */}
      <div className="relative flex-1 overflow-auto px-3.5 py-3" style={{ background: 'var(--g-1e1e1e)', borderBottom: '1px solid var(--g-333333)' }}>
        <div className="text-[9px] uppercase tracking-wider mb-2 font-sans font-medium" style={{ color: 'var(--g-555555)' }}>SQL</div>
        <button
          onClick={handleCopy}
          title={t('common.copy') + ' SQL'}
          className="absolute top-2.5 right-2.5 w-6 h-6 flex items-center justify-center rounded transition-colors"
          style={{ background: 'var(--g-2d2d2d)', border: '1px solid var(--g-444444)', color: copied ? 'var(--c-teal)' : 'var(--g-858585)' }}
        >
          {copied ? (
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
              <path d="M3 8L6.5 11.5L13 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
              <rect x="3" y="3" width="9" height="9" rx="1" stroke="currentColor" strokeWidth="1.3"/>
              <path d="M6 3V2H13V9H12" stroke="currentColor" strokeWidth="1.3"/>
            </svg>
          )}
        </button>
        <div className="font-mono text-[12px] leading-5 whitespace-pre-wrap break-words pr-8">
          <SqlHighlight sql={entry.sql} />
        </div>

        {entry.error && (
          <div className="mt-3 p-3 rounded flex gap-2.5 text-[11px]"
            style={{ background: 'color-mix(in srgb, var(--c-red) 7.8%, transparent)', border: '1px solid color-mix(in srgb, var(--c-red) 26.7%, transparent)', color: 'var(--c-red)' }}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0 mt-px">
              <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M8 4V9M8 11.5V11.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
            <div>
              <div className="font-semibold mb-1">{entry.status === 'cancelled' ? t('queryLog.queryCancelled') : t('queryLog.executionError')}</div>
              <div className="font-mono text-[11px] leading-relaxed">{entry.error}</div>
            </div>
          </div>
        )}
      </div>

      {/* plan + grade + hints footer */}
      <div className="shrink-0 px-3.5 py-2 flex flex-col gap-2" style={{ background: 'var(--g-252526)' }}>
        {entry.plan && <PlanTimeline plan={entry.plan} />}
        <div className="flex items-start gap-3">
          <GradeBadge grade={entry.grade ?? '?'} />
          {(entry.hints?.length ?? 0) > 0 && (
            <ul className="flex flex-col gap-1 min-w-0">
              {entry.hints.map((h, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[10px]" style={{ color: 'var(--g-858585)' }}>
                  <span className="shrink-0 mt-px" style={{ color: 'var(--c-amber)' }}>›</span>
                  {h}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Sparkline ────────────────────────────────────────────────────────────────

const SPARK_SIZE = 30

function sparkColor(e: QueryLogEntry): string {
  if (e.status === 'error' || e.status === 'cancelled') return STATUS_COLOR[e.status]
  if (e.status === 'slow' || (e.durationMs ?? 0) > 1000) return STATUS_COLOR.slow
  return STATUS_COLOR.ok
}

/** The last queries of the current view (period + filter + search); click a bar to select it. */
function Sparkline({ entries, selectedId, onSelect }: {
  entries: QueryLogEntry[]
  selectedId: number | null
  onSelect: (id: number) => void
}) {
  const { t } = useTranslation()
  const tt = t as (key: string, opts?: Record<string, unknown>) => string
  const [hover, setHover] = useState<{ entry: QueryLogEntry; x: number; y: number } | null>(null)
  const last = entries.slice(-SPARK_SIZE)
  const maxDur = Math.max(...last.map((e) => e.durationMs ?? 0), 1)
  if (last.length === 0) return null

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <span className="text-[9px] uppercase tracking-wider select-none cursor-help" style={{ color: 'var(--g-555555)' }} title={t('queryLog.sparkHint')}>
        {t('queryLog.sparkLabel', { n: last.length })}
      </span>
      <div className="flex items-end gap-px h-5" onMouseLeave={() => setHover(null)}>
        {last.map((e) => {
          const dur = e.durationMs ?? 0
          const h = Math.max(2, (Math.log(dur + 1) / Math.log(maxDur + 1)) * 20)
          const sel = e.id === selectedId
          return (
            // Full-height hit area so short bars are easy to hover and click
            <span key={e.id}
              onClick={() => onSelect(e.id)}
              onMouseEnter={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect()
                setHover({ entry: e, x: r.left + r.width / 2, y: r.bottom })
              }}
              className="flex items-end h-full cursor-pointer"
              style={{ width: 4 }}>
              <span style={{
                width: '100%', height: h, borderRadius: 1,
                background: sparkColor(e),
                opacity: sel || hover?.entry.id === e.id ? 1 : 0.7,
                outline: sel ? '1px solid var(--g-d4d4d4)' : 'none', outlineOffset: 1,
              }} />
            </span>
          )
        })}
      </div>

      {hover && (
        <div className="fixed z-50 pointer-events-none rounded shadow-2xl text-[10.5px] flex flex-col gap-1"
          style={{
            left: Math.min(Math.max(8, hover.x - 150), window.innerWidth - 308), top: hover.y + 6, width: 300,
            background: 'var(--g-252526)', border: '1px solid var(--g-454545)', padding: '7px 9px', fontFamily: 'var(--sans, sans-serif)',
          }}>
          <div className="flex items-center gap-1.5">
            <KindChip kind={hover.entry.kind ?? 'OTHER'} />
            <StatusBadge status={hover.entry.status ?? 'ok'} />
            <span className="ml-auto font-mono" style={{ color: 'var(--g-858585)' }}>{fmtDateTime(hover.entry.ranAt)}</span>
          </div>
          <div className="flex items-center gap-3 font-mono" style={{ color: 'var(--g-d4d4d4)' }}>
            <span><span style={{ color: 'var(--g-666666)' }}>{t('queryLog.labelDuration')} </span>
              <span style={{ color: sparkColor(hover.entry) }}>{fmtDur(hover.entry.durationMs, tt)}</span></span>
            <span><span style={{ color: 'var(--g-666666)' }}>{t('queryLog.labelRows')} </span>
              {hover.entry.rowCount != null ? hover.entry.rowCount.toLocaleString() : '—'}</span>
            {hover.entry.database && <span className="truncate" style={{ color: 'var(--c-teal)' }}>{hover.entry.database}</span>}
          </div>
          {hover.entry.sourceLabel && (
            <div className="truncate" style={{ color: 'var(--g-858585)' }}>{t('queryLog.source')}: {hover.entry.sourceLabel}</div>
          )}
          <div className="font-mono truncate" style={{ color: 'var(--g-c0c0c0)' }}>
            <SqlRowPreview sql={hover.entry.sql} kind={hover.entry.kind ?? 'OTHER'} />
          </div>
          {hover.entry.error && (
            <div className="font-mono line-clamp-2 break-all" style={{ color: 'var(--c-red)' }}>{hover.entry.error.split('\n')[0]}</div>
          )}
          <div className="text-[9px]" style={{ color: 'var(--g-555555)' }}>{t('queryLog.sparkClick')}</div>
        </div>
      )}
    </div>
  )
}


// ─── Period helpers ───────────────────────────────────────────────────────────

type Filter = QueryLogFilter
type Layout = 'vertical' | 'horizontal'
type Period = 'today' | '7d' | '30d' | 'all' | 'custom'

function dayStart(daysAgo = 0): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - daysAgo)
  return d.getTime()
}

/** "YYYY-MM-DD" (local) → ms at local midnight, optionally shifted by whole days */
function parseDateInput(s: string, addDays = 0): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return undefined
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + addDays).getTime()
}

function toDateInput(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function periodRange(p: Period, from: string, to: string): { from?: number; to?: number } {
  switch (p) {
    case 'today': return { from: dayStart(0) }
    case '7d':    return { from: dayStart(6) }
    case '30d':   return { from: dayStart(29) }
    case 'all':   return {}
    case 'custom': return { from: parseDateInput(from), to: parseDateInput(to, 1) }
  }
}

function matchesFilter(e: QueryLogEntry, f: Filter): boolean {
  if (f === 'errors') return e.status === 'error' || e.status === 'cancelled'
  if (f === 'slow') return e.status === 'slow'
  if (f === 'writes') return ['UPDATE', 'INSERT', 'DELETE', 'DDL'].includes(e.kind)
  if (f === 'mine') return e.origin === 'user'
  return true
}

function fmtDateTime(ts: number): string {
  const d = new Date(ts)
  return `${toDateInput(ts)} ${fmtTime(d.getTime())}`
}

function fmtSessionStart(ts: number, lang: string): string {
  return new Date(ts).toLocaleString(lang, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const EMPTY_COUNTS: Record<Filter, number> = { all: 0, mine: 0, errors: 0, slow: 0, writes: 0 }

// ─── Main component ───────────────────────────────────────────────────────────

export default function QueryLogPanel({ onOpenSql, onRunSql, onOpenScript }: {
  onOpenSql?: (sql: string) => void
  onRunSql?: (sql: string) => void
  onOpenScript?: (scriptId: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [entries, setEntries] = useState<QueryLogEntry[]>([])
  const [counts, setCounts] = useState<Record<Filter, number>>(EMPTY_COUNTS)
  const [total, setTotal] = useState(0)
  const [sessions, setSessions] = useState<Map<number, number>>(new Map())
  const [currentSessionId, setCurrentSessionId] = useState(0)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [period, setPeriod] = useState<Period>('today')
  const [dateFrom, setDateFrom] = useState(() => toDateInput(dayStart(6)))
  const [dateTo, setDateTo] = useState(() => toDateInput(Date.now()))
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [layout, setLayout] = useState<Layout>('vertical')
  const [explaining, setExplaining] = useState(false)
  const [deleting, setDeleting] = useState<QueryLogEntry | null>(null)
  const listEndRef = useRef<HTMLDivElement>(null)
  const autoScrollRef = useRef(true)
  const listRef = useRef<HTMLDivElement>(null)

  const range = useMemo(() => periodRange(period, dateFrom, dateTo), [period, dateFrom, dateTo])
  // Live entries are appended only while the period reaches "now"
  const isLive = range.to == null || range.to > Date.now()

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 250)
    return () => clearTimeout(id)
  }, [search])

  const reload = useCallback(async () => {
    if (!window.api?.queryLog) return
    const page = await window.api.queryLog.query({ ...range, filter, search: debouncedSearch })
    setEntries(page.entries)
    setCounts(page.counts)
    setTotal(page.total)
    setCurrentSessionId(page.currentSessionId)
    setSessions(new Map(page.sessions.map((s) => [s.id, s.startedAt])))
    setSelectedId((cur) => (cur != null && page.entries.some((e) => e.id === cur)) ? cur : page.entries[page.entries.length - 1]?.id ?? null)
    autoScrollRef.current = true
  }, [range, filter, debouncedSearch])

  // Keep the latest query params for the live listeners below
  const liveRef = useRef({ range, filter, search: debouncedSearch, isLive })
  liveRef.current = { range, filter, search: debouncedSearch, isLive }

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    if (!window.api?.queryLog) return
    const offEntry = window.api.queryLog.onEntry((entry) => {
      const { range: r, filter: f, search: s, isLive: live } = liveRef.current
      if (!live || (r.from != null && entry.ranAt < r.from)) return
      const q = s.trim().toLowerCase()
      if (q && !entry.sql.toLowerCase().includes(q) && !(entry.sourceLabel ?? '').toLowerCase().includes(q)) return
      setCounts((c) => {
        const next = { ...c, all: c.all + 1 }
        for (const k of ['mine', 'errors', 'slow', 'writes'] as const) if (matchesFilter(entry, k)) next[k] += 1
        return next
      })
      if (!matchesFilter(entry, f)) return
      setEntries((prev) => [...prev, entry])
      setTotal((n) => n + 1)
      const isAutoExplain = (entry.sourceLabel ?? '').startsWith('auto · explain')
      if (!isAutoExplain) setSelectedId(entry.id)
    })
    const offUpdate = window.api.queryLog.onEntryUpdate?.((updated) => {
      setEntries((prev) => prev.map((e) => e.id === updated.id ? updated : e))
    })
    // Settings → Query log can delete history
    const onChanged = () => { void reload() }
    window.addEventListener('dbstudio:querylog-changed', onChanged)
    return () => { offEntry(); offUpdate?.(); window.removeEventListener('dbstudio:querylog-changed', onChanged) }
  }, [reload])

  // Auto-scroll list when new entry arrives
  useEffect(() => {
    if (autoScrollRef.current) listEndRef.current?.scrollIntoView({ behavior: 'instant' })
  }, [entries.length])

  function handleListScroll() {
    const el = listRef.current
    if (!el) return
    autoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
  }

  const selected = useMemo(
    () => entries.find((e) => e.id === selectedId) ?? entries[entries.length - 1] ?? null,
    [entries, selectedId]
  )

  const perSession = useMemo(() => {
    const m = new Map<number, number>()
    for (const e of entries) m.set(e.sessionId ?? 0, (m.get(e.sessionId ?? 0) ?? 0) + 1)
    return m
  }, [entries])

  const handleExplain = useCallback(async () => {
    if (!selected || !selected.connectionId || explaining) return
    setExplaining(true)
    try {
      await window.api.queryLog.explain(selected.id, selected.connectionId, selected.database, selected.sql)
    } finally {
      setExplaining(false)
    }
  }, [selected, explaining])

  async function confirmDelete(entry: QueryLogEntry) {
    await window.api.queryLog.delete(entry.id)
    setSelectedId(null)
    await reload()
  }

  function selectFromSparkline(id: number) {
    const entry = entries.find((e) => e.id === id)
    if (!entry) return
    autoScrollRef.current = false
    setSelectedId(id)
    // Make sure the row is visible: expand its session, then scroll to it
    setCollapsed((prev) => {
      const key = entry.sessionId ?? 0
      if (!prev.has(key)) return prev
      const next = new Set(prev)
      next.delete(key)
      return next
    })
    requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-log-id="${id}"]`)?.scrollIntoView({ block: 'center' })
    })
  }

  function toggleSession(id: number) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function handleExport() {
    const SEP = ';'
    const cell = (v: string) => (v.includes(SEP) || v.includes('"') || v.includes('\n'))
      ? `"${v.replace(/"/g, '""')}"` : v
    const headers = ['time', 'session', 'kind', 'status', 'duration_ms', 'row_count', 'database', 'source', 'tx', 'sql', 'error']
    const rows = entries.map((e) => [
      fmtDateTime(e.ranAt),
      String(e.sessionId),
      e.kind ?? 'OTHER',
      e.status ?? 'ok',
      String(e.durationMs ?? ''),
      String(e.rowCount ?? ''),
      e.database ?? '',
      e.sourceLabel ?? '',
      e.tx ? 'true' : 'false',
      e.sql.replace(/\s+/g, ' '),
      e.error ?? '',
    ].map(cell).join(SEP))
    const csv = [headers.join(SEP), ...rows].join('\r\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `query-log-${Date.now()}.csv`
    a.click()
  }

  const FILTERS: { k: Filter; label: string; color?: string }[] = [
    { k: 'all',    label: t('queryLog.filterAll') },
    { k: 'mine',   label: t('queryLog.filterMine'),   color: 'var(--c-cyan)' },
    { k: 'errors', label: t('queryLog.filterErrors'), color: 'var(--c-red)' },
    { k: 'slow',   label: t('queryLog.filterSlow'),   color: 'var(--c-amber)' },
    { k: 'writes', label: t('queryLog.filterWrites'), color: 'var(--c-purple)' },
  ]

  const PERIODS: { k: Period; label: string }[] = [
    { k: 'today', label: t('queryLog.periodToday') },
    { k: '7d',    label: t('queryLog.period7d') },
    { k: '30d',   label: t('queryLog.period30d') },
    { k: 'all',   label: t('queryLog.periodAll') },
  ]

  const dateInputStyle: React.CSSProperties = {
    background: 'var(--g-2d2d2d)', border: '1px solid var(--g-444444)', color: 'var(--g-d4d4d4)', colorScheme: 'dark',
    fontSize: 10, height: 22, padding: '0 4px', borderRadius: 3, fontFamily: 'monospace',
  }

  return (
    <div className="flex flex-col h-full" style={{ background: 'var(--g-1e1e1e)', color: 'var(--g-d4d4d4)', fontFamily: 'var(--sans, sans-serif)' }}>

      {/* ── Toolbar ── */}
      <div className="flex items-center gap-1.5 px-2 py-[5px] shrink-0 flex-wrap" style={{ borderBottom: '1px solid var(--g-333333)', background: 'var(--g-1e1e1e)' }}>

        {/* period segmented control */}
        <div className="flex items-center h-[22px] rounded overflow-hidden shrink-0" style={{ border: '1px solid var(--g-333333)' }}>
          {PERIODS.map((p, i) => {
            const active = period === p.k
            return (
              <button key={p.k} onClick={() => setPeriod(p.k)}
                className="px-[8px] h-full text-[10px] transition-colors"
                style={{
                  background: active ? '#0e7490' : 'transparent',
                  color: active ? '#fff' : 'var(--g-858585)',
                  borderLeft: i > 0 ? '1px solid var(--g-333333)' : 'none',
                }}>
                {p.label}
              </button>
            )
          })}
          <button onClick={() => setPeriod('custom')} title={t('queryLog.periodCustom')}
            className="px-[7px] h-full flex items-center transition-colors"
            style={{ background: period === 'custom' ? '#0e7490' : 'transparent', color: period === 'custom' ? '#fff' : 'var(--g-858585)', borderLeft: '1px solid var(--g-333333)' }}>
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
              <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3"/>
              <path d="M2 6.5H14M5 1.5V4M11 1.5V4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
            </svg>
          </button>
        </div>

        {period === 'custom' && (
          <div className="flex items-center gap-1 text-[10px] shrink-0" style={{ color: 'var(--g-858585)' }}>
            <span>{t('queryLog.dateFrom')}</span>
            <input type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} style={dateInputStyle} />
            <span>{t('queryLog.dateTo')}</span>
            <input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} style={dateInputStyle} />
          </div>
        )}

        <span className="w-px h-4 shrink-0" style={{ background: 'var(--g-333333)' }} />

        {/* filter chips */}
        {FILTERS.map((f) => {
          const active = filter === f.k
          return (
            <button key={f.k} onClick={() => setFilter(f.k)}
              className="flex items-center gap-1 px-[7px] h-[22px] rounded text-[10px] transition-colors"
              style={{
                background: active ? 'var(--g-2d2d2d)' : 'transparent',
                border: `1px solid ${active ? 'var(--g-555555)' : 'var(--g-333333)'}`,
                color: active ? 'var(--g-d4d4d4)' : 'var(--g-858585)',
              }}>
              {f.color && <span className="w-[5px] h-[5px] rounded-full shrink-0" style={{ background: f.color }} />}
              {f.label}
              <span className="px-1 rounded text-[9px] font-bold font-mono" style={{ background: 'var(--g-333333)', color: 'var(--g-666666)' }}>
                {counts[f.k].toLocaleString()}
              </span>
            </button>
          )
        })}

        {/* search */}
        <div className="flex items-center gap-1.5 h-[22px] flex-1 min-w-[100px] max-w-[260px] px-2 rounded"
          style={{ background: 'var(--g-2d2d2d)', border: '1px solid var(--g-333333)' }}>
          <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
            <circle cx="7" cy="7" r="4.5" style={{ stroke: 'var(--g-666666)' }} strokeWidth="1.3"/>
            <path d="M10.5 10.5 L13 13" style={{ stroke: 'var(--g-666666)' }} strokeWidth="1.3" strokeLinecap="round"/>
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={t('queryLog.searchPlaceholder')}
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--g-d4d4d4)', fontFamily: 'monospace', fontSize: 10 }}
          />
        </div>

        {/* sparkline */}
        <Sparkline entries={entries} selectedId={selected?.id ?? null} onSelect={selectFromSparkline} />

        <div className="flex-1" />

        {/* layout toggle */}
        <button onClick={() => setLayout((l) => l === 'vertical' ? 'horizontal' : 'vertical')}
          title={layout === 'vertical' ? 'Side-by-side' : 'List + Detail'}
          className="w-[22px] h-[22px] flex items-center justify-center rounded transition-colors hover:bg-[var(--g-2d2d2d)]"
          style={{ border: '1px solid var(--g-333333)', color: 'var(--g-858585)' }}>
          {layout === 'vertical' ? (
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <rect x="2" y="2" width="12" height="5" rx="1" stroke="currentColor" strokeWidth="1.2"/>
              <rect x="2" y="9" width="12" height="5" rx="1" stroke="currentColor" strokeWidth="1.2"/>
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <rect x="2" y="2" width="5" height="12" rx="1" stroke="currentColor" strokeWidth="1.2"/>
              <rect x="9" y="2" width="5" height="12" rx="1" stroke="currentColor" strokeWidth="1.2"/>
            </svg>
          )}
        </button>

        {/* export */}
        <button onClick={handleExport} title={t('queryLog.export')}
          className="w-[22px] h-[22px] flex items-center justify-center rounded transition-colors hover:bg-[var(--g-2d2d2d)]"
          style={{ border: '1px solid var(--g-333333)', color: 'var(--g-858585)' }}>
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
            <path d="M8 3V11M5 8L8 11L11 8M3 13H13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
          </svg>
        </button>
      </div>

      {/* ── Main area ── */}
      <div className="flex flex-1 min-h-0" style={{ flexDirection: layout === 'vertical' ? 'column' : 'row' }}>

        {/* LIST */}
        <div className="flex flex-col min-h-0 min-w-0"
          style={{
            flex: '1 1 0',
            borderRight: layout === 'horizontal' ? '1px solid var(--g-333333)' : 'none',
            borderBottom: layout === 'vertical' ? '1px solid var(--g-333333)' : 'none',
          }}>

          {/* list header */}
          <div className="grid shrink-0 px-2.5 py-[5px]"
            style={{ gridTemplateColumns: '68px 1fr', borderBottom: '1px solid var(--g-3a3a3a)', background: 'var(--g-252526)' }}>
            <span className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--g-555555)' }}>{t('queryLog.timeHeader')}</span>
            <span className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--g-666666)' }}>SQL</span>
          </div>

          {/* rows */}
          <div ref={listRef} onScroll={handleListScroll} className="flex-1 overflow-auto" style={{ fontFamily: 'monospace' }}>
            {entries.length === 0 && (
              <div className="flex items-center justify-center h-16 text-[11px]" style={{ color: 'var(--g-555555)' }}>
                {counts.all === 0 ? t('queryLog.empty') : t('queryLog.emptyAfterFilter')}
              </div>
            )}
            {entries.map((e, idx) => {
              const sel = e.id === selected?.id
              // Session ids start at 1; 0 groups rows recorded before sessions existed (former History)
              const sKey = e.sessionId ?? 0
              const isLegacy = e.sessionId == null
              const newSession = idx === 0 || (entries[idx - 1].sessionId ?? 0) !== sKey
              const isCollapsed = collapsed.has(sKey)
              const isCurrent = e.sessionId === currentSessionId
              const startedAt = (e.sessionId != null && sessions.get(e.sessionId)) || e.ranAt
              return (
                <React.Fragment key={e.id}>
                  {newSession && (
                    <div onClick={() => toggleSession(sKey)}
                      className="flex items-center gap-2 cursor-pointer select-none text-[10px] sticky top-0 z-[1]"
                      style={{
                        padding: '4px 10px', background: 'var(--g-252526)',
                        borderTop: idx > 0 ? '1px solid var(--g-3a3a3a)' : 'none', borderBottom: '1px solid var(--g-3a3a3a)',
                        fontFamily: 'var(--sans, sans-serif)',
                      }}>
                      <span style={{ color: 'var(--g-666666)', width: 8 }}>{isCollapsed ? '▸' : '▾'}</span>
                      <span className="uppercase tracking-wider font-semibold" style={{ color: isCurrent ? 'var(--c-teal)' : 'var(--g-858585)' }}>
                        {isLegacy ? t('queryLog.sessionLegacy') : t('queryLog.sessionHeader')}
                      </span>
                      <span className="font-mono" style={{ color: 'var(--g-c0c0c0)' }}>{fmtSessionStart(startedAt, i18n.language)}</span>
                      <span style={{ color: 'var(--g-555555)' }}>·</span>
                      <span style={{ color: 'var(--g-858585)' }}>{t('queryLog.sessionEntries', { count: perSession.get(sKey) ?? 0 })}</span>
                      {isCurrent && (
                        <span className="flex items-center gap-1 px-1.5 rounded text-[9px]" style={{ background: 'color-mix(in srgb, var(--c-teal) 9.4%, transparent)', color: 'var(--c-teal)' }}>
                          <span className="w-[5px] h-[5px] rounded-full" style={{ background: 'var(--c-teal)' }} />
                          {t('queryLog.sessionCurrent')}
                        </span>
                      )}
                    </div>
                  )}
                  {!isCollapsed && (
                    <div onClick={() => setSelectedId(e.id)} data-log-id={e.id}
                      className="grid cursor-pointer text-[11px]"
                      style={{
                        gridTemplateColumns: '68px 1fr',
                        padding: '5px 10px',
                        borderBottom: '1px solid var(--g-2a2a2a)',
                        borderLeft: sel ? '2px solid #0e7490' : '2px solid transparent',
                        background: sel ? '#0e395820' : 'transparent',
                      }}
                      onMouseEnter={(ev) => { if (!sel) ev.currentTarget.style.background = 'var(--g-2a2a2a)' }}
                      onMouseLeave={(ev) => { if (!sel) ev.currentTarget.style.background = 'transparent' }}>
                      {/* time */}
                      <div className="select-none leading-5 shrink-0" style={{ color: (e.status ?? 'ok') === 'error' ? 'var(--c-red)' : 'var(--g-555555)' }}
                        title={fmtDateTime(e.ranAt)}>
                        <span className="text-[10.5px] font-mono">{fmtTimeShort(e.ranAt)}</span>
                      </div>
                      {/* SQL + meta */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        {e.tx && (
                          <span className="shrink-0 px-[4px] py-[1px] rounded text-[8px] font-bold tracking-wider"
                            style={{ background: '#ffffff0a', color: 'var(--g-666666)' }}>TX</span>
                        )}
                        <span className="flex-1 truncate font-mono">
                          <SqlRowPreview sql={e.sql} kind={e.kind ?? 'OTHER'} />
                        </span>
                        {e.sourceLabel && (
                          <span className="shrink-0 text-[10px]" style={{ color: 'var(--g-555555)' }}>· {e.sourceLabel}</span>
                        )}
                        {e.durationMs !== null && (
                          <span className="shrink-0 text-[10px] font-mono"
                            style={{ color: (e.status ?? 'ok') === 'slow' ? 'var(--c-amber)' : 'var(--g-555555)' }}>
                            {fmtDur(e.durationMs, t as (key: string, opts?: Record<string, unknown>) => string)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              )
            })}
            <div ref={listEndRef} />
          </div>

          {/* list footer */}
          <div className="flex items-center gap-2 px-2.5 shrink-0 text-[10px]"
            style={{ height: 24, borderTop: '1px solid var(--g-2a2a2a)', background: 'var(--g-252526)', color: 'var(--g-555555)', fontFamily: 'monospace' }}>
            <span>{t('queryLog.entriesCount', { count: entries.length })}</span>
            {total > entries.length && (
              <span style={{ color: 'var(--c-amber)' }}>· {t('queryLog.showingLatest', { shown: entries.length.toLocaleString(), total: total.toLocaleString() })}</span>
            )}
            <span>·</span>
            <span>{t('queryLog.sessionLabel')} {sessionDuration(sessions.get(currentSessionId), t as (key: string, opts?: Record<string, unknown>) => string)}</span>
            <div className="flex-1" />
            {isLive && (
              <span className="flex items-center gap-1.5" style={{ color: 'var(--c-teal)' }}>
                <span className="w-[5px] h-[5px] rounded-full" style={{ background: 'var(--c-teal)' }} />
                live
              </span>
            )}
          </div>
        </div>

        {/* DETAIL PANE */}
        <div className="flex flex-col min-h-0 min-w-0" style={{ flex: '1 1 0' }}>
          {selected ? (
            <QueryDetail
              entry={selected}
              onOpenSql={onOpenSql}
              onRunSql={onRunSql}
              onOpenScript={onOpenScript}
              onExplain={handleExplain}
              explaining={explaining}
              onDelete={() => setDeleting(selected)}
            />
          ) : (
            <div className="flex items-center justify-center flex-1 text-[11px]" style={{ color: 'var(--g-555555)', background: 'var(--g-252526)' }}>
              {t('queryLog.selectToView')}
            </div>
          )}
        </div>

      </div>

      {deleting && (
        <TypedConfirmModal
          title={t('queryLog.deleteTitle')}
          body={
            <div className="flex flex-col gap-2">
              <span>{t('queryLog.deleteBody')}</span>
              <div className="px-2.5 py-2 rounded font-mono text-[11px] truncate" style={{ background: 'var(--g-1e1e1e)', border: '1px solid var(--g-333333)' }}>
                <span style={{ color: 'var(--g-666666)' }}>{fmtDateTime(deleting.ranAt)} · </span>
                <SqlRowPreview sql={deleting.sql} kind={deleting.kind ?? 'OTHER'} />
              </div>
            </div>
          }
          confirmLabel={t('queryLog.deleteConfirmBtn')}
          onConfirm={() => confirmDelete(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}
