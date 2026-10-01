import type { DbType } from '@shared/types'

/**
 * Quote a SQL identifier (table/column) for the given dialect.
 * MySQL uses backticks; PostgreSQL and SQLite use double quotes.
 * Embedded quote characters are stripped/escaped to avoid injection via names.
 */
export function quoteIdent(name: string, dbType: DbType = 'mysql'): string {
  if (dbType === 'mysql') return '`' + name.replace(/`/g, '') + '`'
  // postgres & sqlite: double quotes, escape embedded double quotes
  return '"' + name.replace(/"/g, '""') + '"'
}

/**
 * Render a JS value as a SQL literal for the given dialect.
 * Booleans differ: Postgres wants TRUE/FALSE, MySQL/SQLite accept 1/0.
 */
export function sqlLiteral(v: unknown, dbType: DbType = 'mysql'): string {
  if (v == null) return 'NULL'
  if (typeof v === 'boolean') {
    if (dbType === 'postgres') return v ? 'TRUE' : 'FALSE'
    return v ? '1' : '0'
  }
  if (typeof v === 'number') return String(v)
  // Drivers build Dates from DATETIME in local time, so format them back in local time
  if (v instanceof Date) return `'${formatDateTime(v)}'`
  if (v instanceof Uint8Array) {
    const hex = Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')
    return dbType === 'postgres' ? `'\\x${hex}'` : `X'${hex}'`
  }
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  // MySQL treats backslash as an escape character inside string literals
  if (dbType === 'mysql') s = s.replace(/\\/g, '\\\\')
  return `'${s.replace(/'/g, "''")}'`
}

/** Local "YYYY-MM-DD HH:MM:SS" — same as what the grid displays. */
export function formatDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** Only MySQL supports `UPDATE ... LIMIT n`. */
export function supportsUpdateLimit(dbType: DbType = 'mysql'): boolean {
  return dbType === 'mysql'
}
