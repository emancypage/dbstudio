import type { DbType } from '@shared/types'
import { quoteIdent, sqlLiteral, formatDateTime } from './sqlDialect'

export type ExportFormat = 'csv' | 'sql'

type Row = Record<string, unknown>

// ─── CSV (RFC 4180, CRLF, UTF-8 with BOM so Excel detects the encoding) ─────

function csvCell(v: unknown): string {
  if (v == null) return ''
  let s: string
  if (v instanceof Date) s = formatDateTime(v)
  else if (v instanceof Uint8Array) s = Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')
  else if (typeof v === 'object') s = JSON.stringify(v)
  else s = String(v)
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s
}

function csvHeader(columns: string[]): string {
  return '﻿' + columns.map(csvCell).join(',') + '\r\n'
}

function csvRows(columns: string[], rows: Row[]): string {
  return rows.map((r) => columns.map((c) => csvCell(r[c])).join(',') + '\r\n').join('')
}

// ─── SQL (multi-row INSERTs) ───────────────────────────────────────────────

const SQL_BATCH = 100

function sqlHeader(table: string, description: string): string {
  return `-- DBStudio export: ${table}\n-- ${description}\n-- ${formatDateTime(new Date())}\n\n`
}

function sqlRows(table: string, columns: string[], rows: Row[], dbType: DbType): string {
  if (rows.length === 0) return ''
  const head = `INSERT INTO ${quoteIdent(table, dbType)} (${columns.map((c) => quoteIdent(c, dbType)).join(', ')}) VALUES\n`
  let out = ''
  for (let i = 0; i < rows.length; i += SQL_BATCH) {
    const values = rows.slice(i, i + SQL_BATCH)
      .map((r) => `  (${columns.map((c) => sqlLiteral(r[c], dbType)).join(', ')})`)
      .join(',\n')
    out += `${head}${values};\n\n`
  }
  return out
}

// ─── Public API ────────────────────────────────────────────────────────────

export interface ExportWriter {
  /** Text written once before the first batch (needs the column list). */
  header: (columns: string[]) => string
  /** Text for a batch of rows. */
  rows: (columns: string[], rows: Row[]) => string
}

export function createWriter(format: ExportFormat, table: string, dbType: DbType, description: string): ExportWriter {
  if (format === 'csv') return { header: csvHeader, rows: csvRows }
  return {
    header: () => sqlHeader(table, description),
    rows: (columns, rows) => sqlRows(table, columns, rows, dbType),
  }
}
