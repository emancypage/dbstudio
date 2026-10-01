import React, { useState, useEffect, useRef } from 'react'
import { X, FileSpreadsheet, FileCode2, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { DbType } from '@shared/types'
import { quoteIdent, sqlLiteral } from '../../lib/sqlDialect'
import type { ExportFormat } from '../../lib/exportFormat'
import { runExport } from '../../lib/exportRunner'
import { useToast } from '../../context/ToastContext'

type Scope = 'selected' | 'filter' | 'table'

const LS_FORMAT = 'dbstudio:exportFormat'

interface Props {
  connectionId: string
  database: string
  table: string
  dbType: DbType
  pkCols: string[]
  whereClause: string
  orderBy: string
  filterCount: number | null
  selectedRows: Record<string, unknown>[]
  selectedColumns: string[]
  onClose: () => void
}

export default function ExportModal({
  connectionId, database, table, dbType, pkCols, whereClause, orderBy,
  filterCount, selectedRows, selectedColumns, onClose,
}: Props) {
  const { t } = useTranslation()
  const { showToast } = useToast()
  const hasFilter = whereClause.trim() !== ''
  const [format, setFormat] = useState<ExportFormat>(() => {
    try { return localStorage.getItem(LS_FORMAT) === 'sql' ? 'sql' : 'csv' } catch { return 'csv' }
  })
  const [scope, setScope] = useState<Scope>(selectedRows.length > 0 ? 'selected' : hasFilter ? 'filter' : 'table')
  const [tableCount, setTableCount] = useState<number | null>(hasFilter ? null : filterCount)
  const [progress, setProgress] = useState<{ done: number; total: number | null } | null>(null)
  const cancelRef = useRef(false)
  const running = progress !== null

  // Total row count for "Entire table" (with no filter it equals the filter count)
  useEffect(() => {
    if (!hasFilter) return
    window.api.query.execute(connectionId, database, `SELECT COUNT(*) FROM ${quoteIdent(table, dbType)}`, '', undefined, true)
      .then((r) => { const v = r.rows[0] ? Object.values(r.rows[0])[0] : null; setTableCount(v != null ? Number(v) : null) })
      .catch(() => {})
  }, [connectionId, database, table, dbType, hasFilter])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !running) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, running])

  function chooseFormat(f: ExportFormat) {
    setFormat(f)
    try { localStorage.setItem(LS_FORMAT, f) } catch {}
  }

  // The SELECT that reproduces the chosen rows; it is logged so the export can be repeated
  function buildSql(): { sql: string; repeatable: boolean } {
    const q = (c: string) => quoteIdent(c, dbType)
    let sql = `SELECT * FROM ${q(table)}`
    let repeatable = true
    if (scope === 'filter' && hasFilter) {
      sql += ` WHERE ${whereClause}`
    } else if (scope === 'selected') {
      if (pkCols.length === 0) {
        repeatable = false
        sql = `/* ${selectedRows.length} selected rows; no primary key, so they cannot be re-selected */ ${sql}`
      } else if (pkCols.length === 1) {
        sql += ` WHERE ${q(pkCols[0])} IN (${selectedRows.map((r) => sqlLiteral(r[pkCols[0]], dbType)).join(', ')})`
      } else {
        sql += ` WHERE ${selectedRows.map((r) => `(${pkCols.map((c) => `${q(c)} = ${sqlLiteral(r[c], dbType)}`).join(' AND ')})`).join(' OR ')}`
      }
    }
    // A stable order keeps LIMIT/OFFSET pages from overlapping
    const order = orderBy.trim() || pkCols.map(q).join(', ')
    if (order) sql += ` ORDER BY ${order}`
    return { sql, repeatable }
  }

  async function run() {
    const suffix = scope === 'selected' ? '_selected' : scope === 'filter' ? '_filtered' : ''
    const filePath = await window.api.files.saveDialog(`${table}${suffix}.${format}`, format)
    if (!filePath) return

    const { sql, repeatable } = buildSql()
    const total = scope === 'selected' ? selectedRows.length : scope === 'filter' ? filterCount : tableCount
    cancelRef.current = false
    setProgress({ done: 0, total })

    try {
      const res = await runExport({
        connectionId, database, sql,
        info: { format, scope, table, dbType, repeatable },
        rows: scope === 'selected' ? { columns: selectedColumns, rows: selectedRows } : undefined,
      }, filePath, {
        onProgress: (done) => setProgress({ done, total }),
        isCancelled: () => cancelRef.current,
      })

      const fileName = filePath.split(/[\\/]/).pop() ?? filePath
      if (res.cancelled) {
        showToast(t('tableViewer.exportCancelled'), { type: 'warning' })
      } else {
        showToast(t('tableViewer.exportDone', { count: res.rows.toLocaleString(), file: fileName }), {
          action: { label: t('tableViewer.exportShowFile'), onClick: () => { void window.api.files.reveal(filePath) } },
        })
      }
      onClose()
    } catch (e) {
      setProgress(null)
      showToast(t('tableViewer.exportFailed', { error: e instanceof Error ? e.message : String(e) }), { type: 'error' })
    }
  }

  const scopes: { key: Scope; label: string; count: number | null; disabled: boolean; hint?: string }[] = [
    { key: 'selected', label: t('tableViewer.exportScopeSelected'), count: selectedRows.length, disabled: selectedRows.length === 0 },
    { key: 'filter', label: t('tableViewer.exportScopeFilter'), count: hasFilter ? filterCount : null, disabled: !hasFilter,
      hint: hasFilter ? whereClause : t('tableViewer.exportNoFilter') },
    { key: 'table', label: t('tableViewer.exportScopeTable'), count: tableCount, disabled: false },
  ]

  const formats: { key: ExportFormat; label: string; hint: string; icon: React.ReactNode }[] = [
    { key: 'csv', label: t('tableViewer.exportFormatCsv'), hint: t('tableViewer.exportFormatCsvHint'), icon: <FileSpreadsheet size={18} className="text-[var(--c-teal)]" /> },
    { key: 'sql', label: t('tableViewer.exportFormatSql'), hint: t('tableViewer.exportFormatSqlHint'), icon: <FileCode2 size={18} className="text-[var(--c-blue)]" /> },
  ]

  const pct = progress?.total ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !running) onClose() }}
    >
      <div className="w-[440px] max-w-[92vw] flex flex-col bg-vs-sidebar border border-vs-border rounded shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-vs-border">
          <span className="text-sm font-semibold text-vs-text truncate">{t('tableViewer.exportTitle', { table })}</span>
          <button onClick={onClose} disabled={running} className="text-vs-textDim hover:text-vs-text disabled:opacity-30"><X size={15} /></button>
        </div>

        <div className="px-4 py-3 flex flex-col gap-3">
          {/* Format */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-vs-textDim">{t('tableViewer.exportFormat')}</span>
            <div className="grid grid-cols-2 gap-2">
              {formats.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  disabled={running}
                  onClick={() => chooseFormat(f.key)}
                  className={`flex items-start gap-2 text-left px-2.5 py-2 rounded border transition-colors ${
                    format === f.key ? 'border-vs-statusBar bg-vs-statusBar/10' : 'border-vs-border hover:border-vs-textDim'
                  }`}
                >
                  <span className="mt-0.5 shrink-0">{f.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-vs-text">{f.label}</span>
                    <span className="block text-[10px] text-vs-textDim leading-snug">{f.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Scope */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-vs-textDim">{t('tableViewer.exportScope')}</span>
            <div className="flex flex-col rounded border border-vs-border overflow-hidden">
              {scopes.map((s, i) => (
                <label
                  key={s.key}
                  className={`flex items-center gap-2.5 px-2.5 py-1.5 text-xs ${i > 0 ? 'border-t border-vs-border' : ''} ${
                    s.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:bg-vs-hover'
                  } ${scope === s.key ? 'bg-vs-statusBar/10' : ''}`}
                >
                  <input
                    type="radio"
                    name="export-scope"
                    className="accent-[#007acc]"
                    checked={scope === s.key}
                    disabled={s.disabled || running}
                    onChange={() => setScope(s.key)}
                  />
                  <span className="text-vs-text shrink-0">{s.label}</span>
                  {s.hint && (
                    <span className="font-mono text-[10px] text-vs-textDim truncate min-w-0" title={s.hint}>{s.hint}</span>
                  )}
                  <span className="ml-auto font-mono text-[10px] text-[var(--c-sky)] shrink-0">
                    {s.count != null ? s.count.toLocaleString() : s.disabled ? '' : '…'}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-3 px-4 py-2.5 border-t border-vs-border">
          {running ? (
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="h-1 rounded-full bg-vs-input overflow-hidden">
                <div
                  className={`h-full bg-vs-statusBar transition-all ${pct == null ? 'animate-pulse w-full' : ''}`}
                  style={pct != null ? { width: `${pct}%` } : undefined}
                />
              </div>
              <span className="text-[10px] font-mono text-vs-textDim">
                {t('tableViewer.exportProgress', {
                  done: progress!.done.toLocaleString(),
                  total: progress!.total != null ? progress!.total.toLocaleString() : '?',
                })}
              </span>
            </div>
          ) : <div className="flex-1" />}
          <button
            onClick={() => { if (running) cancelRef.current = true; else onClose() }}
            className="px-3 py-1.5 text-xs text-vs-textDim hover:text-vs-text transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={() => void run()}
            disabled={running}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs bg-[#0e7490] hover:bg-[#0c6478] text-white rounded disabled:opacity-60 transition-colors"
          >
            {running && <Loader2 size={12} className="animate-spin" />}
            {t('tableViewer.exportRun')}
          </button>
        </div>
      </div>
    </div>
  )
}
