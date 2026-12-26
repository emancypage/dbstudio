export type DbType = 'mysql' | 'postgres' | 'sqlite'

export interface SSHConfig {
  host: string
  port: number
  user: string
  authType: 'password' | 'key' | 'openssh'
  password?: string
  keyPath?: string
  passphrase?: string
}

export interface ConnectionConfig {
  id: string
  name: string
  type?: DbType          // default 'mysql' for backwards compat
  host: string
  port: number
  user: string
  password: string
  database?: string
  filePath?: string      // SQLite only
  ssh?: SSHConfig
  tags?: string[]
  createdAt: string
}

export interface TestConnectionResult {
  success: boolean
  message: string
  latencyMs?: number
}

export interface TableInfo {
  name: string
  tableType: 'BASE TABLE' | 'VIEW' | string
  sizeBytes?: number
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  key: string
  default: string | null
  extra: string
  refTable?: string | null
  indexName?: string | null
}

export interface QueryResult {
  columns: string[]
  rows: Record<string, unknown>[]
  rowCount: number
  truncated?: boolean
  affectedRows?: number
  durationMs: number
}

export interface IndexInfo {
  name: string
  columns: string[]
  type: string
  unique: boolean
  nullable: boolean
  kind: 'PK' | 'UNIQUE' | 'INDEX'
  cardinality?: number
}

export interface ForeignKeyInfo {
  name: string
  columns: string[]
  refTable: string
  refColumns: string[]
  onUpdate: string
  onDelete: string
}

// ── ERD / Schema Diagram ─────────────────────────────────────────────────────

export interface ERDColumn {
  name: string
  type: string
  pk: boolean
  fk: string | null  // "refTable.refCol"
  uq: boolean
  idx: boolean
  nn: boolean
}

export interface ERDTableData {
  name: string
  cols: ERDColumn[]
}

// ── Script Library ───────────────────────────────────────────────────────────

export interface ScriptFile {
  id: string
  name: string
  /** 'global' | 'db:<connectionId>:<dbName>' | 'table:<connectionId>:<dbName>.<table>' */
  scope: string
  createdAt: number
  updatedAt: number
}

export interface ScriptVersion {
  id: number
  scriptId: string
  content: string
  hash: string
  createdAt: number
}

export interface RunLog {
  id: number
  scriptId: string
  versionId: number
  connectionId: string
  durationMs: number
  rowCount: number
  ranAt: number
}

export interface ErrorLog {
  id: number
  scriptId: string
  contentHash: string
  errorMessage: string
  connectionId: string | null
  ranAt: number
}

export interface ScriptStats {
  runCount: number
  lastRunAt: number | null
  errorCount: number
}

export interface ScriptSuggestions {
  favourites: Array<ScriptFile & { runCount: number }>
  recent: Array<ScriptFile & { lastRunAt: number }>
  contextual: ScriptFile[]
  archiveCandidates: Array<ScriptFile & { lastRunAt: number | null }>
}

export type QueryLogKind =
  | 'SELECT' | 'UPDATE' | 'INSERT' | 'DELETE'
  | 'DDL' | 'EXPLAIN' | 'BEGIN' | 'CONNECT' | 'EXPORT' | 'OTHER'

// Everything needed to inspect and repeat a data export from the query log
export interface ExportLogInfo {
  format: 'csv' | 'sql'
  scope: 'selected' | 'filter' | 'table'
  filePath: string
  table: string
  dbType: DbType
  repeatable: boolean   // false for selected rows of a table without a primary key
}

export interface ExportLogPayload {
  connectionId: string
  database: string | null
  sql: string
  sourceLabel: string
  durationMs: number
  rowCount: number | null
  status: 'ok' | 'error' | 'cancelled'
  error: string | null
  export: ExportLogInfo
}

export type QueryLogStatus = 'ok' | 'slow' | 'error' | 'cancelled'

export type QueryLogGrade = 'A' | 'B' | 'C' | 'D' | 'F' | '?'

export interface QueryLogPlan {
  rows: number
  scan: 'pk' | 'index' | 'range' | 'full' | 'meta'
  cost: number
}

export interface QueryLogEntry {
  id: number
  sql: string
  connectionId: string | null
  database: string | null
  durationMs: number | null
  error: string | null
  rowCount: number | null
  ranAt: number
  kind: QueryLogKind
  status: QueryLogStatus
  sourceLabel: string
  scriptId?: string
  user: string | null
  tx: boolean
  plan?: QueryLogPlan
  grade: QueryLogGrade
  hints: string[]
  export?: ExportLogInfo
  origin: QueryLogOrigin
  sessionId: number | null   // null = recorded before sessions existed (former History)
}

// Who issued the query: 'user' = the user's own runs and edits (formerly the History panel)
export type QueryLogOrigin = 'user' | 'system' | 'mcp' | 'export' | 'explain'

export type NewQueryLogEntry = Omit<QueryLogEntry, 'id' | 'sessionId'>

export type QueryLogFilter = 'all' | 'mine' | 'errors' | 'slow' | 'writes'

export interface QueryLogQuery {
  from?: number          // ran_at >= from (ms)
  to?: number            // ran_at <  to   (ms)
  filter?: QueryLogFilter
  search?: string
  limit?: number
}

export interface QueryLogPage {
  entries: QueryLogEntry[]                  // oldest → newest
  total: number                             // matches before the limit
  counts: Record<QueryLogFilter, number>    // per chip, for the period + search
  currentSessionId: number
  sessions: { id: number; startedAt: number }[]
}

export interface QueryLogStats {
  entries: number
  sessions: number
  oldest: number | null
  retentionDays: number   // 0 = keep forever
}

export interface AnonLog {
  id: number
  sql: string
  connectionId: string | null
  durationMs: number
  rowCount: number | null
  ranAt: number
}

export interface TableAccessLog {
  connectionId: string
  dbName: string
  tableName: string
  accessedAt: number
}

// ── MCP Server ───────────────────────────────────────────────────────────────

export type McpSafeMode = 'full' | 'safe' | 'read_only'

export interface McpDbInfo {
  database: string
  safeMode: McpSafeMode
}

export interface McpSessionInfo {
  connectionId: string
  databases: McpDbInfo[]
}

export interface McpServerStatus {
  running: boolean
  port: number | null
  activeSessions: McpSessionInfo[]
}

