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
  if (v instanceof Date) return `'${v.toISOString().slice(0, 19).replace('T', ' ')}'`
  return `'${String(v).replace(/'/g, "''")}'`
}

/** Only MySQL supports `UPDATE ... LIMIT n`. */
export function supportsUpdateLimit(dbType: DbType = 'mysql'): boolean {
  return dbType === 'mysql'
}
