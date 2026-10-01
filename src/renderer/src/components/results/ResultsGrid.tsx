import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { X, Copy, Check, ArrowRight, ExternalLink, Link2, KeyRound, ChevronRight, Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { QueryResult, DbType } from '@shared/types'
import { quoteIdent, sqlLiteral, formatDateTime } from '../../lib/sqlDialect'
import { withAlpha } from '../../lib/theme'

const ROW_H = 25
const OVERSCAN = 20

interface Props {
  result?: QueryResult
  error?: string
  loading?: boolean
  editMode?: boolean
  pkCols?: string[]
  pendingEdits?: Map<number, Record<string, unknown>>
  onCellChange?: (rowIdx: number, col: string, value: string | null) => void
  onRevertCell?: (rowIdx: number, col: string) => void
  page?: number
  totalRows?: number
  pageSize?: number
  onPageChange?: (page: number) => void
  selectable?: boolean
  tableName?: string
  dbType?: DbType
  onOpenSql?: (sql: string) => void
  onFilterByValue?: (col: string, value: unknown) => void
  resolveReference?: ReferenceResolver
  onExport?: (selectedRows: Record<string, unknown>[], columns: string[]) => void
}

// A row in another table that a foreign-key cell points to
export interface ReferenceTarget {
  table: string
  label: string              // e.g. "id = 40500"
  keyColumns: string[]       // referenced columns in the target table
  sql: string
  load: () => Promise<QueryResult>
}

export type ReferenceResolver = (column: string, row: Record<string, unknown>) => ReferenceTarget | null

// ─── type helpers ──────────────────────────────────────────────────────────

type ValType = 'null' | 'boolean' | 'number' | 'date' | 'string' | 'json'

const TYPE_COLORS: Record<ValType, string> = {
  null: 'var(--g-858585)', boolean: 'var(--c-blue)', number: 'var(--c-green)', date: 'var(--c-purple)', string: 'var(--c-orange)', json: 'var(--c-teal)'
}

const formatDate = formatDateTime

function detectType(val: unknown): ValType {
  if (val === null || val === undefined) return 'null'
  if (typeof val === 'boolean') return 'boolean'
  if (typeof val === 'number') return 'number'
  if (val instanceof Date) return 'date'
  if (typeof val === 'object') return 'json'
  if (typeof val === 'string') {
    const t = val.trim()
    if (t[0] === '{' || t[0] === '[') {
      try { JSON.parse(t); return 'json' } catch {}
    }
  }
  return 'string'
}

function toJson(val: unknown): unknown {
  if (val instanceof Date) return val.toISOString()
  if (typeof val === 'object') return val
  if (typeof val === 'string') { try { return JSON.parse(val) } catch {} }
  return val
}

function toDateInputValue(val: unknown): string {
  let d: Date | null = null
  if (val instanceof Date) {
    d = val
  } else if (typeof val === 'string') {
    const parsed = new Date(val.replace(' ', 'T'))
    if (!isNaN(parsed.getTime())) d = parsed
  }
  if (!d) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ─── JSON raw viewer ───────────────────────────────────────────────────────

function JsonRaw({ value }: { value: unknown }) {
  const raw = escHtml(typeof value === 'string' ? value : JSON.stringify(value, null, 2))
  const html = raw.replace(
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|true|false|null|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
    (m) => {
      if (m[0] === '"') {
        return m.endsWith(':')
          ? `<span style="color:var(--c-sky)">${m}</span>`
          : `<span style="color:var(--c-orange)">${m}</span>`
      }
      if (m === 'true' || m === 'false') return `<span style="color:var(--c-blue)">${m}</span>`
      if (m === 'null')                  return `<span style="color:var(--g-858585)">${m}</span>`
      return `<span style="color:var(--c-green)">${m}</span>`
    }
  )
  return (
    <pre
      className="text-xs font-mono p-0 leading-relaxed"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

// ─── JSON tree viewer ──────────────────────────────────────────────────────

function JsonNode({ value, depth = 0 }: { value: unknown; depth?: number }) {
  const [open, setOpen] = useState(depth < 2)

  if (value === null)             return <span style={{ color: 'var(--g-858585)' }}>null</span>
  if (typeof value === 'boolean') return <span style={{ color: 'var(--c-blue)' }}>{String(value)}</span>
  if (typeof value === 'number')  return <span style={{ color: 'var(--c-green)' }}>{String(value)}</span>
  if (typeof value === 'string')  return <span style={{ color: 'var(--c-orange)' }}>"{value}"</span>

  const isArr = Array.isArray(value)
  const entries: [string, unknown][] = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v])
    : Object.entries(value as Record<string, unknown>)
  const [ob, cb] = isArr ? ['[', ']'] : ['{', '}']

  if (entries.length === 0) return <span className="text-vs-textDim">{ob}{cb}</span>

  return (
    <span>
      <button
        onClick={(e) => { e.stopPropagation(); setOpen(!open) }}
        className="text-vs-textDim hover:text-vs-text w-3 inline-block text-left select-none"
      >
        {open ? '▾' : '▸'}
      </button>
      <span className="text-vs-textDim">{ob}</span>
      {open ? (
        <div style={{ paddingLeft: 14 }}>
          {entries.map(([k, v], i) => (
            <div key={k} className="flex gap-1 items-start flex-wrap">
              {isArr
                ? <span className="text-vs-textDim">{k}:{' '}</span>
                : <span><span style={{ color: 'var(--c-sky)' }}>"{k}"</span><span className="text-vs-textDim">: </span></span>
              }
              <JsonNode value={v} depth={depth + 1} />
              {i < entries.length - 1 && <span className="text-vs-textDim">,</span>}
            </div>
          ))}
        </div>
      ) : (
        <button
          onClick={(e) => { e.stopPropagation(); setOpen(true) }}
          className="text-vs-textDim text-[10px] px-1 hover:text-vs-text"
        >
          {entries.length} {isArr ? 'items' : 'keys'} …
        </button>
      )}
      <span className="text-vs-textDim">{cb}</span>
    </span>
  )
}

// ─── Cell detail modal ─────────────────────────────────────────────────────

interface CellInfo { column: string; value: unknown; reference?: ReferenceTarget | null }

function displayValue(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return formatDate(v)
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

const FK_COLOR = 'var(--c-purple)'

// Columns that usually hold a human-readable name for the row
const TITLE_COLUMNS = ['name', 'title', 'label', 'display_name', 'full_name', 'username', 'email', 'code', 'slug']

function pickTitle(row: Record<string, unknown>, columns: string[]): string | null {
  for (const candidate of TITLE_COLUMNS) {
    const col = columns.find((c) => c.toLowerCase() === candidate)
    const v = col ? row[col] : null
    if (typeof v === 'string' && v.trim()) return v
  }
  return null
}

function RefField({ column, value, isKey }: { column: string; value: unknown; isKey: boolean }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const type = detectType(value)
  const text = displayValue(value)
  const len = text?.length ?? 0
  // 3-column grid: short values take one cell, longer ones span 2 or the full row
  const span = type === 'json' || len > 60 ? 'col-span-3' : len > 22 ? 'col-span-2' : ''
  const wide = span === 'col-span-3'

  function copy() {
    navigator.clipboard.writeText(text ?? 'NULL')
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div
      onClick={copy}
      title={t('results.copyValue')}
      className={`group min-w-0 rounded px-1.5 py-0.5 cursor-pointer hover:bg-vs-hover transition-colors ${span}`}
    >
      <div className="flex items-center gap-1 text-[10px] leading-tight font-mono text-vs-textDim">
        {isKey && <KeyRound size={9} className="text-[var(--c-gold)] shrink-0" />}
        <span className="truncate">{column}</span>
        <span className="ml-auto shrink-0">
          {copied
            ? <Check size={10} className="text-[var(--c-teal)]" />
            : <Copy size={10} className="opacity-0 group-hover:opacity-60 transition-opacity" />}
        </span>
      </div>
      {text == null ? (
        <div className="font-mono text-xs text-vs-textDim italic">NULL</div>
      ) : (
        <div
          className={`font-mono text-xs ${wide ? 'whitespace-pre-wrap break-all line-clamp-3' : 'truncate'} leading-snug`}
          style={{ color: TYPE_COLORS[type] }}
        >
          {text}
        </div>
      )}
    </div>
  )
}

function ReferencedRow({ target, onOpenSql, onClose }: {
  target: ReferenceTarget
  onOpenSql?: (sql: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [state, setState] = useState<{ loading: boolean; row?: Record<string, unknown>; columns?: string[]; error?: string }>({ loading: true })

  useEffect(() => {
    let cancelled = false
    target.load()
      .then((r) => { if (!cancelled) setState({ loading: false, row: r.rows[0], columns: r.columns }) })
      .catch((e) => { if (!cancelled) setState({ loading: false, error: e instanceof Error ? e.message : String(e) }) })
    return () => { cancelled = true }
  }, [target])

  const title = state.row && state.columns ? pickTitle(state.row, state.columns) : null

  return (
    <div
      className="mt-3 rounded-md border border-vs-border bg-vs-bg/60 overflow-hidden"
      style={{ borderLeft: `3px solid ${FK_COLOR}` }}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-2.5 py-1 border-b border-vs-border" style={{ background: withAlpha(FK_COLOR, 5) }}>
        <Link2 size={13} style={{ color: FK_COLOR }} className="shrink-0" />
        <span className="text-[10px] uppercase tracking-wider font-semibold text-vs-textDim shrink-0">
          {t('results.referencedRow')}
        </span>
        <ArrowRight size={11} className="text-vs-textDim shrink-0" />
        <span className="font-mono text-xs font-semibold truncate" style={{ color: FK_COLOR }}>{target.table}</span>
        <span
          className="font-mono text-[10px] px-1.5 py-0.5 rounded truncate"
          style={{ background: withAlpha(FK_COLOR, 13), color: 'var(--c-pink)' }}
        >
          {target.label}
        </span>
        <div className="flex-1" />
        {onOpenSql && (
          <button
            onClick={() => { onOpenSql(target.sql); onClose() }}
            title={t('results.openReferenceSql')}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-vs-border text-[10px] font-mono text-vs-textDim hover:text-vs-text hover:bg-vs-hover transition-colors shrink-0"
          >
            SQL <ExternalLink size={10} />
          </button>
        )}
      </div>

      {/* Body */}
      {state.loading && (
        <div className="grid grid-cols-3 gap-1.5 p-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-7 rounded bg-vs-hover animate-pulse" />
          ))}
        </div>
      )}
      {state.error && (
        <div className="px-2.5 py-2 text-xs font-mono text-[var(--c-red)] whitespace-pre-wrap">{state.error}</div>
      )}
      {!state.loading && !state.error && !state.row && (
        <div className="px-2.5 py-2 text-xs text-vs-textDim italic">{t('results.referenceNotFound', { table: target.table })}</div>
      )}
      {state.row && state.columns && (
        <>
          {title && (
            <div className="px-2.5 pt-1.5 text-[13px] font-medium text-vs-text truncate" title={title}>{title}</div>
          )}
          <div className="grid grid-cols-3 grid-flow-row-dense gap-x-1 p-1">
            {state.columns.map((col) => (
              <RefField key={col} column={col} value={state.row![col]} isKey={target.keyColumns.includes(col)} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function CellModal({ cell, onClose, onOpenSql }: { cell: CellInfo; onClose: () => void; onOpenSql?: (sql: string) => void }) {
  const { t } = useTranslation()
  const type = detectType(cell.value)
  const isJson = type === 'json'
  const [mode, setMode] = useState<'tree' | 'raw'>('tree')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function copyValue() {
    let text: string
    if (cell.value == null) text = 'NULL'
    else if (cell.value instanceof Date) text = formatDate(cell.value)
    else if (typeof cell.value === 'object') text = JSON.stringify(cell.value, null, 2)
    else text = String(cell.value)
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const typeColor = TYPE_COLORS

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="flex flex-col bg-vs-sidebar border border-vs-border rounded shadow-2xl w-[680px] max-w-[90vw] max-h-[80vh]">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-vs-border shrink-0">
          <span className="font-mono text-sm text-[var(--c-sky)] truncate flex-1">{cell.column}</span>
          <span
            className="text-[10px] px-1.5 py-0.5 rounded border"
            style={{ color: typeColor[type], borderColor: withAlpha(typeColor[type], 31) }}
          >
            {type}
          </span>
          <button
            onClick={copyValue}
            title={t('results.copyValue')}
            className="flex items-center gap-1 text-vs-textDim hover:text-vs-text transition-colors"
          >
            {copied ? <Check size={13} className="text-[var(--c-teal)]" /> : <Copy size={13} />}
          </button>
          {isJson && (
            <div className="flex rounded border border-vs-border overflow-hidden text-xs">
              <button
                onClick={() => setMode('tree')}
                className={`px-2 py-0.5 transition-colors ${mode === 'tree' ? 'bg-vs-selected text-white' : 'text-vs-textDim hover:text-vs-text'}`}
              >
                ⊞ tree
              </button>
              <button
                onClick={() => setMode('raw')}
                className={`px-2 py-0.5 transition-colors ${mode === 'raw' ? 'bg-vs-selected text-white' : 'text-vs-textDim hover:text-vs-text'}`}
              >
                {'{ }'} raw
              </button>
            </div>
          )}
          <button onClick={onClose} className="text-vs-textDim hover:text-vs-text transition-colors ml-1">
            <X size={15} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-4 selectable">
          {type === 'null' && (
            <span className="text-vs-textDim italic text-sm">NULL</span>
          )}
          {type === 'boolean' && (
            <span className="font-mono text-sm" style={{ color: 'var(--c-blue)' }}>{String(cell.value)}</span>
          )}
          {type === 'number' && (
            <span className="font-mono text-sm" style={{ color: 'var(--c-green)' }}>{String(cell.value)}</span>
          )}
          {type === 'date' && (
            <div className="flex flex-col gap-1">
              <span className="font-mono text-sm" style={{ color: 'var(--c-purple)' }}>{formatDate(cell.value as Date)}</span>
              <span className="text-xs text-vs-textDim">{(cell.value as Date).toISOString()}</span>
            </div>
          )}
          {type === 'string' && (
            <pre className="font-mono text-xs whitespace-pre-wrap break-all" style={{ color: 'var(--c-orange)' }}>
              {String(cell.value)}
            </pre>
          )}
          {isJson && mode === 'raw' && (
            <JsonRaw value={toJson(cell.value)} />
          )}
          {isJson && mode === 'tree' && (
            <div className="font-mono text-xs">
              <JsonNode value={toJson(cell.value)} depth={0} />
            </div>
          )}
          {cell.reference && (
            <ReferencedRow target={cell.reference} onOpenSql={onOpenSql} onClose={onClose} />
          )}
        </div>
      </div>
    </div>
  )
}

// ─── JSON edit modal ──────────────────────────────────────────────────────

function JsonEditModal({
  column, initialValue, onSave, onClose
}: {
  column: string
  initialValue: unknown
  onSave: (value: string | null) => void
  onClose: () => void
}) {
  function toText(v: unknown): string {
    if (v == null) return ''
    if (typeof v === 'string') { try { return JSON.stringify(JSON.parse(v), null, 2) } catch { return v } }
    return JSON.stringify(v, null, 2)
  }

  const [text, setText] = useState(() => toText(initialValue))
  const [jsonError, setJsonError] = useState<string | null>(null)
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    textareaRef.current?.focus()
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleSave() {
    const trimmed = text.trim()
    if (trimmed === '') { onSave(null); return }
    try { JSON.parse(trimmed) } catch { setJsonError('Invalid JSON'); return }
    onSave(trimmed)
  }

  const { t } = useTranslation()

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="flex flex-col bg-vs-sidebar border border-vs-border rounded shadow-2xl w-[680px] max-w-[90vw]" style={{ maxHeight: '80vh' }}>
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-vs-border shrink-0">
          <span className="font-mono text-sm text-[var(--c-sky)] truncate flex-1">{column}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded border text-[var(--c-teal)] border-[color-mix(in_srgb,var(--c-teal)_50%,transparent)]">json</span>
          <button onClick={onClose} className="text-vs-textDim hover:text-vs-text transition-colors ml-1">
            <X size={15} />
          </button>
        </div>
        <div className="flex-1 overflow-hidden p-3 min-h-0">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => { setText(e.target.value); setJsonError(null) }}
            className="w-full font-mono text-xs border border-vs-border rounded p-2 outline-none focus:border-vs-statusBar resize-none"
            style={{ height: '300px', backgroundColor: 'var(--g-1e1e1e)', color: 'var(--g-d4d4d4)', colorScheme: 'dark' }}
            spellCheck={false}
          />
          {jsonError && <p className="text-xs text-[var(--c-red)] mt-1">{jsonError}</p>}
        </div>
        <div className="flex gap-2 justify-end px-4 py-3 border-t border-vs-border shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-sm text-vs-textDim hover:text-vs-text hover:bg-vs-hover rounded transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-1.5 text-sm bg-[#0e7490] hover:bg-[#0c6478] text-white rounded transition-colors"
          >
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Inline edit cell ─────────────────────────────────────────────────────

function InlineEditCell({
  column, originalVal, pendingVal, isPk,
  onCommit, onRevert,
}: {
  column: string
  originalVal: unknown
  pendingVal: unknown
  isPk: boolean
  onCommit: (value: string | null) => void
  onRevert?: () => void
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [jsonModal, setJsonModal] = useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const isDirty = pendingVal !== undefined
  const displayVal = isDirty ? pendingVal : originalVal
  const origType = detectType(originalVal)
  const isJson = origType === 'json'
  const isDate = origType === 'date'

  const displayStr = displayVal == null
    ? null
    : displayVal instanceof Date ? formatDate(displayVal)
    : typeof displayVal === 'object' ? JSON.stringify(displayVal)
    : String(displayVal)

  useEffect(() => { if (editing) inputRef.current?.focus() }, [editing])

  if (isPk) {
    return (
      <span className="text-vs-textDim opacity-70 select-none truncate block w-full" title={t('results.pkReadOnly')}>
        {displayStr ?? <em className="italic">NULL</em>}
      </span>
    )
  }

  if (isJson) {
    return (
      <>
        <span
          onDoubleClick={() => setJsonModal(true)}
          className={`block w-full truncate cursor-pointer ${isDirty ? 'text-[var(--c-lime)]' : ''}`}
          title={isDirty ? t('results.changedDblClick') : t('results.dblClickEditJson')}
        >
          {displayStr == null
            ? <span className="text-vs-textDim italic">NULL</span>
            : displayStr}
        </span>
        {jsonModal && (
          <JsonEditModal
            column={column}
            initialValue={isDirty ? pendingVal : originalVal}
            onSave={(v) => {
              const origStr = isDirty
                ? (pendingVal == null ? null : String(pendingVal))
                : (originalVal == null ? null : (typeof originalVal === 'object' ? JSON.stringify(originalVal) : String(originalVal)))
              if (v !== origStr) onCommit(v)
              setJsonModal(false)
            }}
            onClose={() => setJsonModal(false)}
          />
        )}
      </>
    )
  }

  if (isDate && editing) {
    const dateInputVal = toDateInputValue(displayVal)
    return (
      <input
        ref={inputRef}
        type="datetime-local"
        step="1"
        defaultValue={dateInputVal}
        onBlur={(e) => {
          if (!e.target.value) { onCommit(null); setEditing(false); return }
          const mysqlDate = e.target.value.replace('T', ' ')
          if (mysqlDate !== (displayStr ?? '')) onCommit(mysqlDate)
          setEditing(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (!e.currentTarget.value) { onCommit(null); setEditing(false); return }
            const mysqlDate = e.currentTarget.value.replace('T', ' ')
            if (mysqlDate !== (displayStr ?? '')) onCommit(mysqlDate)
            setEditing(false)
          }
          if (e.key === 'Escape') setEditing(false)
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full min-w-[180px] bg-vs-input border border-vs-statusBar outline-none px-1 text-vs-text font-mono text-xs"
        style={{ colorScheme: 'dark' }}
      />
    )
  }

  if (!editing) {
    if (isDirty) {
      return (
        <div className="flex items-center gap-1 w-full min-w-0 group">
          <span
            className="w-[5px] h-[5px] rounded-full bg-[var(--c-purple)] shrink-0"
            style={{ boxShadow: '0 0 0 2px rgba(197,134,192,0.25)' }}
            title={t('results.oldValue', { value: displayStr ?? 'NULL' })}
          />
          <span
            onDoubleClick={() => setEditing(true)}
            className="flex-1 truncate cursor-text text-[var(--c-purple)] font-medium"
            title={t('results.changedValue', { value: displayStr ?? 'NULL' })}
          >
            {displayStr == null ? <span className="italic opacity-60">NULL</span> : displayStr}
          </span>
          <button
            onClick={(e) => { e.stopPropagation(); onRevert?.() }}
            className="shrink-0 opacity-0 group-hover:opacity-100 text-vs-textDim hover:text-[var(--c-red)] text-[12px] leading-none px-0.5 transition-opacity"
            title={t('results.revertCell')}
          >
            ↩
          </button>
        </div>
      )
    }
    return (
      <span
        onDoubleClick={() => setEditing(true)}
        className="block w-full truncate cursor-text"
        title={displayStr ?? 'NULL'}
      >
        {displayStr == null
          ? <span className="text-vs-textDim italic">NULL</span>
          : displayStr}
      </span>
    )
  }

  return (
    <div className="relative">
      <span className="absolute -top-[14px] left-0 px-1 py-px bg-vs-accent text-white text-[8px] font-bold font-mono tracking-wider rounded-sm leading-tight pointer-events-none z-10">
        EDIT
      </span>
      <input
        ref={inputRef}
        defaultValue={displayStr ?? ''}
        onBlur={(e) => {
          const newVal = e.target.value === '' ? null : e.target.value
          if (newVal !== (displayStr ?? null)) onCommit(newVal)
          setEditing(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const newVal = e.currentTarget.value === '' ? null : e.currentTarget.value
            if (newVal !== (displayStr ?? null)) onCommit(newVal)
            setEditing(false)
          }
          if (e.key === 'Escape') setEditing(false)
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full min-w-[80px] bg-vs-bg border-2 border-vs-accent outline-none px-1 text-vs-text font-mono text-xs"
        style={{ boxShadow: '0 0 0 3px rgba(14,165,233,0.15)' }}
      />
    </div>
  )
}

// ─── Main ──────────────────────────────────────────────────────────────────

export default function ResultsGrid({ result, error, loading, editMode, pkCols = [], pendingEdits, onCellChange, onRevertCell, page = 0, totalRows, pageSize = 10000, onPageChange, selectable, tableName, dbType = 'mysql', onOpenSql, onFilterByValue, resolveReference, onExport }: Props) {
  const { t } = useTranslation()
  const [activeCell, setActiveCell] = useState<CellInfo | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewHeight, setViewHeight] = useState(800)

  // ── Row selection ────────────────────────────────────────────────────
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set())
  const [anchorRow, setAnchorRow] = useState<number | null>(null)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; col: string | null; value: unknown } | null>(null)
  const [copySubOpen, setCopySubOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Reset selection when result changes
  useEffect(() => { setSelectedRows(new Set()); setAnchorRow(null) }, [result])

  // Escape clears selection and closes menu
  useEffect(() => {
    if (!selectable) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { setSelectedRows(new Set()); setAnchorRow(null); setContextMenu(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectable])

  // Click outside closes context menu
  useEffect(() => {
    if (!contextMenu) return
    function onDown() { setContextMenu(null) }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [contextMenu])

  // Keep the menu inside the window once its real height is known
  useLayoutEffect(() => {
    setCopySubOpen(false)
    const el = menuRef.current
    if (!contextMenu || !el) return
    const overflow = el.getBoundingClientRect().bottom - (window.innerHeight - 8)
    if (overflow > 0) el.style.top = `${Math.max(8, contextMenu.y - overflow)}px`
  }, [contextMenu])

  function handleRowClick(i: number, e: React.MouseEvent) {
    if (!selectable) return
    if (e.shiftKey && anchorRow !== null) {
      const min = Math.min(anchorRow, i)
      const max = Math.max(anchorRow, i)
      const range = new Set<number>()
      for (let j = min; j <= max; j++) range.add(j)
      setSelectedRows(range)
    } else if (e.ctrlKey || e.metaKey) {
      setSelectedRows(prev => {
        const next = new Set(prev)
        if (next.has(i)) next.delete(i); else next.add(i)
        return next
      })
      setAnchorRow(i)
    } else {
      setSelectedRows(new Set([i]))
      setAnchorRow(i)
    }
  }

  function handleCellContextMenu(i: number, col: string | null, value: unknown, e: React.MouseEvent) {
    if (!selectable) return
    e.preventDefault()
    e.stopPropagation()
    if (!selectedRows.has(i)) { setSelectedRows(new Set([i])); setAnchorRow(i) }
    const menuW = 260, menuH = 200
    setContextMenu({
      x: Math.min(e.clientX, window.innerWidth  - menuW - 8),
      y: Math.min(e.clientY, window.innerHeight - menuH - 8),
      col,
      value,
    })
  }

  function getSelectedData() {
    if (!result) return []
    return Array.from(selectedRows).sort((a, b) => a - b).map(i => result.rows[i]).filter(Boolean)
  }

  function copyAsJson() {
    const rows = getSelectedData()
    const val = rows.length === 1 ? rows[0] : rows
    navigator.clipboard.writeText(JSON.stringify(val, (_, v) => v instanceof Date ? formatDate(v) : v, 2))
  }

  function copyAsSqlInsert() {
    if (!result) return
    const rows = getSelectedData()
    const tbl = tableName ? quoteIdent(tableName, dbType) : quoteIdent('table', dbType)
    const cols = result.columns.map(c => quoteIdent(c, dbType)).join(', ')
    const values = rows.map(row =>
      `(${result.columns.map(col => sqlLiteral(row[col], dbType)).join(', ')})`
    ).join(',\n')
    navigator.clipboard.writeText(`INSERT INTO ${tbl} (${cols})\nVALUES\n${values};`)
  }

  function copyAsTsv() {
    if (!result) return
    const rows = getSelectedData()
    const header = result.columns.join('\t')
    const lines = rows.map(row =>
      result.columns.map(col => {
        const v = row[col]
        if (v == null) return ''
        if (v instanceof Date) return formatDate(v)
        if (typeof v === 'object') return JSON.stringify(v)
        return String(v).replace(/\t/g, ' ').replace(/\n/g, ' ')
      }).join('\t')
    )
    navigator.clipboard.writeText([header, ...lines].join('\n'))
  }

  function copyAsMarkdown() {
    if (!result) return
    const rows = getSelectedData()
    const cols = result.columns
    const toStr = (v: unknown) => {
      if (v == null) return 'NULL'
      if (v instanceof Date) return formatDate(v)
      if (typeof v === 'object') return JSON.stringify(v)
      return String(v).replace(/\|/g, '\\|')
    }
    const widths = cols.map(c => Math.max(c.length, ...rows.map(r => toStr(r[c]).length)))
    const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.length))
    const header = '| ' + cols.map((c, i) => pad(c, widths[i])).join(' | ') + ' |'
    const sep    = '| ' + widths.map(w => '-'.repeat(w)).join(' | ') + ' |'
    const lines  = rows.map(row =>
      '| ' + cols.map((c, i) => pad(toStr(row[c]), widths[i])).join(' | ') + ' |'
    )
    navigator.clipboard.writeText([header, sep, ...lines].join('\n'))
  }

  function copyColumnValues(col: string) {
    if (!result) return
    const rows = getSelectedData()
    const lines = rows.map(row => {
      const v = row[col]
      if (v == null) return 'NULL'
      if (v instanceof Date) return formatDate(v)
      if (typeof v === 'object') return JSON.stringify(v)
      return String(v)
    })
    navigator.clipboard.writeText(lines.join('\n'))
  }

  function copyColumnForIn(col: string) {
    if (!result) return
    const rows = getSelectedData()
    const literals = rows.map(row => sqlLiteral(row[col], dbType))
    navigator.clipboard.writeText(literals.join(', '))
  }

  function generateInsertSql(): string {
    if (!result) return ''
    const rows = getSelectedData()
    const tbl = tableName ? quoteIdent(tableName, dbType) : quoteIdent('table', dbType)
    const cols = result.columns.map(c => quoteIdent(c, dbType)).join(', ')
    const values = rows.map(row =>
      `  (${result.columns.map(col => sqlLiteral(row[col], dbType)).join(', ')})`
    ).join(',\n')
    return `INSERT INTO ${tbl} (${cols})\nVALUES\n${values};`
  }

  function generateDeleteSql(): string {
    if (!result || !tableName) return ''
    const rows = getSelectedData()
    const tbl = quoteIdent(tableName, dbType)
    if (pkCols.length === 1) {
      const pk = pkCols[0]
      const vals = rows.map(row => sqlLiteral(row[pk], dbType)).join(', ')
      return `DELETE FROM ${tbl}\nWHERE ${quoteIdent(pk, dbType)} IN (${vals});`
    }
    const conditions = rows.map(row =>
      '(' + pkCols.map(pk => `${quoteIdent(pk, dbType)} = ${sqlLiteral(row[pk], dbType)}`).join(' AND ') + ')'
    ).join('\n   OR ')
    return `DELETE FROM ${tbl}\nWHERE ${conditions};`
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const obs = new ResizeObserver(() => setViewHeight(el.clientHeight))
    obs.observe(el)
    setViewHeight(el.clientHeight)
    return () => obs.disconnect()
  }, [result])

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop)
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-vs-textDim text-sm gap-2">
        <span className="animate-spin inline-block w-4 h-4 border-2 border-vs-statusBar border-t-transparent rounded-full" />
        {t('editor.queryRunning')}
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-4 overflow-auto h-full selectable">
        <div className="bg-[var(--c-error-bg)] border border-[var(--c-error-line)] rounded p-3 text-sm text-[var(--c-red)] font-mono whitespace-pre-wrap">
          {error}
        </div>
      </div>
    )
  }

  if (!result) {
    return (
      <div className="flex items-center justify-center h-full text-vs-textDim text-sm">
        {t('editor.noResults')}
      </div>
    )
  }

  const isDml = result.columns.length === 0

  return (
    <div className="flex flex-col h-full">
      {/* Status bar */}
      <div className="flex items-center gap-4 px-3 py-1 border-b border-vs-border text-xs text-vs-textDim shrink-0">
        {isDml ? (
          <span className="text-[var(--c-teal)]">
            {t('results.affectedRows')}: <strong className="text-[var(--c-sky)]">{result.affectedRows ?? 0}</strong>
          </span>
        ) : (
          <span>
            {t('results.rows')}: <strong className="text-[var(--c-sky)]">{result.rows.length}</strong>
            {result.truncated && !onPageChange && (
              <span className="ml-1 text-[var(--c-orange)]">{t('results.truncated', { shown: result.rows.length.toLocaleString(), total: result.rowCount.toLocaleString() })}</span>
            )}
          </span>
        )}
        <span>
          {t('results.time')}: <strong className="text-[var(--c-sky)]">{result.durationMs} {t('results.ms')}</strong>
        </span>
        {!isDml && onPageChange && (totalRows !== undefined || page > 0) && (() => {
          const totalPages = totalRows !== undefined ? Math.ceil(totalRows / pageSize) : null
          const hasPrev = page > 0
          const hasNext = result.rows.length >= pageSize || (totalRows !== undefined && (page + 1) * pageSize < totalRows)
          return (
            <div className="flex items-center gap-1 ml-auto">
              {totalRows !== undefined && (
                <span className="mr-1 text-vs-textDim">
                  {t('results.total')}: <strong className="text-[var(--c-sky)]">{totalRows.toLocaleString()}</strong>
                </span>
              )}
              <button
                onClick={() => onPageChange(page - 1)}
                disabled={!hasPrev}
                className="px-1.5 py-0.5 rounded hover:bg-vs-hover disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title={t('results.prevPage')}
              >
                ‹
              </button>
              <span className="px-1 select-none">
                {page + 1}{totalPages !== null ? ` / ${totalPages}` : ''}
              </span>
              <button
                onClick={() => onPageChange(page + 1)}
                disabled={!hasNext}
                className="px-1.5 py-0.5 rounded hover:bg-vs-hover disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title={t('results.nextPage')}
              >
                ›
              </button>
            </div>
          )
        })()}
      </div>

      {isDml && (
        <div className="flex items-center justify-center flex-1 text-[var(--c-teal)] text-sm">
          {t('results.querySuccess')}
        </div>
      )}

      {!isDml && (() => {
        const visibleRows = result.rows.length
        const startIdx = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN)
        const endIdx = Math.min(visibleRows, Math.ceil((scrollTop + viewHeight) / ROW_H) + OVERSCAN)
        const paddingTop = startIdx * ROW_H
        const paddingBottom = (visibleRows - endIdx) * ROW_H
        const colSpan = result.columns.length + 1

        return (
          <div ref={scrollRef} className="flex-1 overflow-auto selectable" onScroll={handleScroll}>
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className="bg-vs-panelHeader">
                  <th className="w-10 px-2 py-1.5 text-right text-vs-textDim border-b border-r border-vs-border font-normal select-none">
                    #
                  </th>
                  {result.columns.map((col) => (
                    <th
                      key={col}
                      className="px-2 py-1.5 text-left text-[var(--c-sky)] border-b border-r border-vs-border font-medium whitespace-nowrap"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paddingTop > 0 && <tr style={{ height: paddingTop }}><td colSpan={colSpan} /></tr>}
                {result.rows.slice(startIdx, endIdx).map((row, relIdx) => {
                  const i = startIdx + relIdx
                  const rowEdits = pendingEdits?.get(i)
                  const rowDirty = rowEdits && Object.keys(rowEdits).length > 0
                  return (
                    <tr
                      key={i}
                      onClick={(e) => handleRowClick(i, e)}
                      className={`border-b border-vs-border ${
                        selectedRows.has(i) ? 'bg-[#007acc22] hover:bg-[#007acc33]'
                        : rowDirty ? 'bg-[color-mix(in_srgb,var(--c-purple)_3.1%,transparent)]'
                        : 'hover:bg-vs-hover'
                      }${selectable ? ' cursor-pointer select-none' : ''}`}
                    >
                      <td
                        onContextMenu={(e) => handleCellContextMenu(i, null, null, e)}
                        className={`px-2 py-1 text-right text-vs-textDim border-r border-vs-border select-none relative ${rowDirty ? 'bg-[color-mix(in_srgb,var(--c-purple)_9.4%,transparent)]' : ''}`}
                      >
                        {rowDirty && <span className="absolute top-0 bottom-0 left-0 w-[2px] bg-[var(--c-purple)]" />}
                        {page * pageSize + i + 1}
                      </td>
                      {result.columns.map((col) => {
                        const val = row[col]
                        const pendingVal = rowEdits?.[col]
                        const isPk = pkCols.includes(col)
                        const display = val == null
                          ? null
                          : val instanceof Date ? formatDate(val)
                          : typeof val === 'object' ? JSON.stringify(val) : String(val)

                        if (editMode) {
                          return (
                            <td
                              key={col}
                              onContextMenu={(e) => handleCellContextMenu(i, col, val, e)}
                              className={`px-2 py-1 border-r border-vs-border max-w-xs ${pendingVal !== undefined ? 'overflow-visible' : 'overflow-hidden'} ${isPk ? 'cursor-default' : 'cursor-text'} ${pendingVal !== undefined ? 'bg-[color-mix(in_srgb,var(--c-purple)_6.3%,transparent)]' : ''}`}
                            >
                              <InlineEditCell
                                column={col}
                                originalVal={val}
                                pendingVal={pendingVal}
                                isPk={isPk}
                                onCommit={(v) => onCellChange?.(i, col, v)}
                                onRevert={() => onRevertCell?.(i, col)}
                              />
                            </td>
                          )
                        }

                        return (
                          <td
                            key={col}
                            onDoubleClick={() => setActiveCell({ column: col, value: val, reference: resolveReference?.(col, row) })}
                            onContextMenu={(e) => handleCellContextMenu(i, col, val, e)}
                            className="px-2 py-1 text-vs-text border-r border-vs-border max-w-xs truncate cursor-default"
                            title={display ?? 'NULL'}
                          >
                            {display == null
                              ? <span className="text-vs-textDim italic">NULL</span>
                              : display
                            }
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
                {paddingBottom > 0 && <tr style={{ height: paddingBottom }}><td colSpan={colSpan} /></tr>}
              </tbody>
            </table>
          </div>
        )
      })()}

      {activeCell && (
        <CellModal cell={activeCell} onClose={() => setActiveCell(null)} onOpenSql={onOpenSql} />
      )}

      {contextMenu && selectable && (
        <div
          ref={menuRef}
          className="fixed z-50 bg-vs-sidebar border border-vs-border rounded shadow-2xl py-1 min-w-[260px] text-xs"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={e => e.stopPropagation()}
        >
          {/* Header: row count */}
          <div className="px-3 py-1.5 text-[10px] text-vs-textDim border-b border-vs-border mb-1 font-mono">
            {t('tableViewer.rowsSelected', { count: selectedRows.size })}
          </div>

          {/* Cell-specific actions */}
          {contextMenu.col != null && (
            <>
              {onFilterByValue && (
                <button
                  onClick={() => { onFilterByValue(contextMenu.col!, contextMenu.value); setContextMenu(null) }}
                  className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5"
                >
                  <span className="text-vs-textDim font-mono text-[10px] w-8">🔍</span>
                  <span>{t('tableViewer.filterByValue')}</span>
                  <span className="ml-auto text-vs-textDim font-mono truncate max-w-[90px]">
                    {contextMenu.value == null ? 'NULL' : String(contextMenu.value).slice(0, 20)}
                  </span>
                </button>
              )}
              <button
                onClick={() => { copyColumnValues(contextMenu.col!); setContextMenu(null) }}
                className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5"
              >
                <span className="text-vs-textDim font-mono text-[10px] w-8">≡</span>
                {t('tableViewer.copyColValues', { col: contextMenu.col })}
              </button>
              <button
                onClick={() => { copyColumnForIn(contextMenu.col!); setContextMenu(null) }}
                className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5"
              >
                <span className="text-vs-textDim font-mono text-[10px] w-8">IN</span>
                {t('tableViewer.copyForIn')}
              </button>
              <div className="my-1 border-t border-vs-border" />
            </>
          )}

          {/* Copy as ▸ submenu */}
          <div
            className="relative"
            onMouseEnter={() => setCopySubOpen(true)}
            onMouseLeave={() => setCopySubOpen(false)}
          >
            <button
              onClick={() => setCopySubOpen((v) => !v)}
              className={`w-full text-left px-3 py-1.5 flex items-center gap-2.5 ${copySubOpen ? 'bg-vs-hover' : 'hover:bg-vs-hover'}`}
            >
              <Copy size={11} className="text-vs-textDim w-8" />
              {t('tableViewer.copyAs')}
              <ChevronRight size={12} className="ml-auto text-vs-textDim" />
            </button>
            {copySubOpen && (
              <div
                className="absolute -top-1 z-50 bg-vs-sidebar border border-vs-border rounded shadow-2xl py-1 min-w-[180px]"
                style={contextMenu.x + 260 + 190 > window.innerWidth ? { right: '100%' } : { left: '100%' }}
              >
                {([
                  ['{}', 'fmtJson', copyAsJson],
                  ['SQL', 'fmtSqlInsert', copyAsSqlInsert],
                  ['TSV', 'fmtTsv', copyAsTsv],
                  ['MD', 'fmtMarkdown', copyAsMarkdown],
                ] as const).map(([icon, key, fn]) => (
                  <button
                    key={key}
                    onClick={() => { fn(); setContextMenu(null) }}
                    className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5"
                  >
                    <span className="text-vs-textDim font-mono text-[10px] w-8">{icon}</span>
                    {t(`tableViewer.${key}`)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Export to file */}
          {onExport && result && (
            <button
              onClick={() => { onExport(getSelectedData(), result.columns); setContextMenu(null) }}
              className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5"
            >
              <Download size={11} className="text-vs-textDim w-8" />
              {t('tableViewer.exportData')}
            </button>
          )}

          {/* Open in editor actions */}
          {onOpenSql && tableName && (
            <>
              <div className="my-1 border-t border-vs-border" />
              <button
                onClick={() => { onOpenSql(generateInsertSql()); setContextMenu(null) }}
                className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5"
              >
                <span className="text-vs-textDim font-mono text-[10px] w-8">⊕</span>
                {t('tableViewer.openAsInsert')}
              </button>
              {pkCols.length > 0 && (
                <button
                  onClick={() => { onOpenSql(generateDeleteSql()); setContextMenu(null) }}
                  className="w-full text-left px-3 py-1.5 hover:bg-vs-hover flex items-center gap-2.5 text-[var(--c-red)]"
                >
                  <span className="font-mono text-[10px] w-8">✕</span>
                  {t('tableViewer.openAsDelete')}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
