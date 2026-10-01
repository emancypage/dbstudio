import React, { useState, useCallback, useEffect, useRef } from 'react'
import {
  Database, Table2, ChevronRight, ChevronDown,
  KeyRound, Key, Link2, Hash, Columns3, Loader2, Eye, Plug2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConnections } from '@renderer/context/ConnectionsContext'
import { useMcp } from '@renderer/context/McpContext'
import { useToast } from '@renderer/context/ToastContext'
import type { TableInfo, ColumnInfo, McpSafeMode } from '@shared/types'

interface DbState {
  loading: boolean
  tables?: TableInfo[]
  expanded: boolean
}

interface TableState {
  loading: boolean
  columns?: ColumnInfo[]
  expanded: boolean
}

interface Props {
  connectionId: string
  onTableSelect?: (connectionId: string, database: string, table: string) => void
}

const SYSTEM_DBS = new Set(['information_schema', 'mysql', 'performance_schema', 'sys'])

function fmtBytes(n: number): string {
  if (n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1).replace('.', ',')} KiB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MiB`
  return `${(n / 1024 ** 3).toFixed(1).replace('.', ',')} GiB`
}

function sizeBarColor(n: number): string {
  if (n >= 1024 ** 3)        return 'var(--c-red)'
  if (n >= 100 * 1024 ** 2)  return 'var(--c-orange)'
  return 'var(--c-steel)'
}

function sizeTextClass(n: number): string {
  if (n >= 1024 ** 3)       return 'text-[var(--c-red)]'
  if (n >= 100 * 1024 ** 2) return 'text-[var(--c-orange)]'
  return 'text-vs-textDim'
}

function lsJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') ?? fallback } catch { return fallback }
}

function dbLsKey(connId: string)    { return `dbstudio:expandedDbs:${connId}` }
function tableLsKey(connId: string) { return `dbstudio:expandedTables:${connId}` }

const SAFE_MODE_LABELS: Record<McpSafeMode, string> = {
  read_only: 'READ',
  safe: 'SAFE',
  full: 'FULL',
}

const SAFE_MODE_CYCLE: McpSafeMode[] = ['read_only', 'safe', 'full']

export default function SchemaTree({ connectionId, onTableSelect }: Props) {
  const { t } = useTranslation()
  const { activeConnectionId, databasesByConn, activeDatabase: globalActiveDb, setActiveDatabase, activate } = useConnections()
  const databases = databasesByConn[connectionId] ?? []
  const isActiveConn = connectionId === activeConnectionId
  // Highlight the selected database only in the connection the editor targets
  const activeDatabase = isActiveConn ? globalActiveDb : null
  const { isEnabled, getSafeMode, enableDb, disableDb, setSafeMode, serverRunning } = useMcp()
  const { showToast } = useToast()
  const [dbStates, setDbStates] = useState<Record<string, DbState>>({})
  const [tableStates, setTableStates] = useState<Record<string, TableState>>({})
  const [dbSizes, setDbSizes] = useState<Record<string, number>>({})
  const restoredRef = useRef(false)

  // ── Restore expansion on mount ─────────────────────────────────────────
  useEffect(() => {
    if (!connectionId || databases.length === 0 || restoredRef.current) return
    restoredRef.current = true

    const savedExpandedDbs: string[]    = lsJson(dbLsKey(connectionId), [])
    const savedExpandedTables: string[] = lsJson(tableLsKey(connectionId), [])

    // Always include activeDatabase (it should be visible after restore)
    const toExpand = [...new Set([
      ...savedExpandedDbs,
      ...(activeDatabase ? [activeDatabase] : [])
    ])].filter((db) => databases.includes(db))

    if (toExpand.length === 0) return

    setDbStates((s) => {
      const next = { ...s }
      for (const db of toExpand) next[db] = { loading: true, expanded: true }
      return next
    })

    async function restore() {
      // Load tables for all previously expanded databases
      await Promise.allSettled(
        toExpand.map(async (db) => {
          try {
            const tables = await window.api.schema.tables(connectionId!, db)
            setDbStates((s) => ({ ...s, [db]: { loading: false, expanded: true, tables } }))
          } catch {
            setDbStates((s) => ({ ...s, [db]: { loading: false, expanded: false } }))
          }
        })
      )

      // Load columns for all previously expanded tables
      if (savedExpandedTables.length > 0) {
        await Promise.allSettled(
          savedExpandedTables
            .filter((key) => toExpand.some((db) => key.startsWith(db + '.')))
            .map(async (key) => {
              const dot = key.indexOf('.')
              const db = key.slice(0, dot)
              const table = key.slice(dot + 1)
              try {
                const columns = await window.api.schema.columns(connectionId!, db, table)
                setTableStates((s) => ({ ...s, [key]: { loading: false, expanded: true, columns } }))
              } catch {}
            })
        )
      }
    }

    restore()
  }, [connectionId, databases, activeDatabase])

  // ── Load DB sizes ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!connectionId) return
    window.api.schema.dbSizes(connectionId)
      .then(setDbSizes)
      .catch(() => {})
  }, [connectionId])

  // ── Toggle database ─────────────────────────────────────────────────────
  const toggleDb = useCallback(async (db: string) => {
    const cur = dbStates[db]

    if (cur?.expanded) {
      if (connectionId) {
        const key = dbLsKey(connectionId)
        localStorage.setItem(key, JSON.stringify(lsJson<string[]>(key, []).filter((d) => d !== db)))
      }
      setDbStates((s) => ({ ...s, [db]: { ...cur, expanded: false } }))
      return
    }

    if (connectionId) {
      const key = dbLsKey(connectionId)
      const cur2 = lsJson<string[]>(key, [])
      if (!cur2.includes(db)) localStorage.setItem(key, JSON.stringify([...cur2, db]))
    }

    if (cur?.tables) {
      setDbStates((s) => ({ ...s, [db]: { ...cur, expanded: true } }))
      return
    }

    setDbStates((s) => ({ ...s, [db]: { loading: true, expanded: true } }))
    try {
      const tables = await window.api.schema.tables(connectionId!, db)
      setDbStates((s) => ({ ...s, [db]: { loading: false, expanded: true, tables } }))
    } catch {
      setDbStates((s) => ({ ...s, [db]: { loading: false, expanded: false } }))
    }
  }, [dbStates, connectionId])

  // ── Toggle table ────────────────────────────────────────────────────────
  const toggleTable = useCallback(async (db: string, table: string) => {
    const key = `${db}.${table}`
    const cur = tableStates[key]

    if (cur?.expanded) {
      if (connectionId) {
        const lsKey = tableLsKey(connectionId)
        localStorage.setItem(lsKey, JSON.stringify(lsJson<string[]>(lsKey, []).filter((k) => k !== key)))
      }
      setTableStates((s) => ({ ...s, [key]: { ...cur, expanded: false } }))
      return
    }

    if (connectionId) {
      const lsKey = tableLsKey(connectionId)
      const cur2 = lsJson<string[]>(lsKey, [])
      if (!cur2.includes(key)) localStorage.setItem(lsKey, JSON.stringify([...cur2, key]))
    }

    if (cur?.columns) {
      setTableStates((s) => ({ ...s, [key]: { ...cur, expanded: true } }))
      return
    }

    setTableStates((s) => ({ ...s, [key]: { loading: true, expanded: true } }))
    try {
      const columns = await window.api.schema.columns(connectionId!, db, table)
      setTableStates((s) => ({ ...s, [key]: { loading: false, expanded: true, columns } }))
    } catch {
      setTableStates((s) => ({ ...s, [key]: { loading: false, expanded: false } }))
    }
  }, [tableStates, connectionId])

  if (!connectionId) return null

  return (
    <div className="py-1 text-sm select-none">
      {databases.map((db) => {
        const ds = dbStates[db]
        const isActive = db === activeDatabase
        const isSystem = SYSTEM_DBS.has(db)
        const dbTotalSize = dbSizes[db] ?? 0
        const mcpOn = !isSystem && connectionId ? isEnabled(connectionId, db) : false
        const curSafeMode = mcpOn && connectionId ? getSafeMode(connectionId, db) : 'read_only'
        return (
          <div key={db}>
            <div style={{ position: 'sticky', top: 0, zIndex: 2, backgroundColor: 'var(--g-1a1a1c)' }}>
            <div
              className={`flex items-center gap-1 px-2 py-0.5 cursor-pointer rounded mx-1 group
                ${isActive ? 'bg-vs-selected text-white' : 'hover:bg-vs-hover'}
                ${isSystem && !isActive ? 'opacity-40' : ''}`}
              onClick={() => {
                if (isActiveConn) setActiveDatabase(db)
                else void activate(connectionId, db).catch(() => {})
                toggleDb(db)
              }}
            >
              {ds?.loading
                ? <Loader2 size={13} className="animate-spin text-vs-statusBar shrink-0" />
                : ds?.expanded
                  ? <ChevronDown size={13} className="text-vs-textDim shrink-0" />
                  : <ChevronRight size={13} className="text-vs-textDim shrink-0" />
              }
              <Database size={14} className="text-[var(--c-ochre)] shrink-0" />
              <span className={`truncate flex-1 min-w-0 ${isActive ? "" : "text-vs-text"}`}>{db}</span>
              {dbTotalSize > 0 && (
                <span className={`text-[10px] font-mono tabular-nums shrink-0 ${isActive ? 'opacity-70' : sizeTextClass(dbTotalSize)}`}>
                  {fmtBytes(dbTotalSize)}
                </span>
              )}
              {/* MCP controls */}
              {!isSystem && connectionId && (
                <div
                  className={`flex items-center gap-0.5 shrink-0 ml-0.5 transition-opacity ${mcpOn ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    title={mcpOn ? t('mcp.disableForDb') : t('mcp.enableForDb')}
                    onClick={() => {
                      if (mcpOn) {
                        disableDb(connectionId, db)
                      } else {
                        enableDb(connectionId, db)
                        if (!serverRunning) {
                          showToast(t('mcp.serverNotRunning'), {
                            type: 'warning',
                            action: {
                              label: t('mcp.openSettings'),
                              onClick: () => window.dispatchEvent(new CustomEvent('dbstudio:open-settings', { detail: { section: 'mcp' } })),
                            },
                          })
                        }
                      }
                    }}
                    className={`flex items-center justify-center w-4 h-4 rounded transition-colors ${mcpOn ? 'text-[var(--c-teal)] hover:text-[var(--c-red)]' : 'text-vs-textDim hover:text-[var(--c-teal)]'}`}
                  >
                    <Plug2 size={10} />
                  </button>
                  {mcpOn && (
                    <button
                      title={
                        curSafeMode === 'read_only'
                          ? t('mcp.readOnlyTooltip')
                          : curSafeMode === 'safe'
                          ? t('mcp.safeTooltip')
                          : t('mcp.fullTooltip')
                      }
                      onClick={() => {
                        const cycle: McpSafeMode[] = ['read_only', 'safe', 'full']
                        const idx = cycle.indexOf(curSafeMode)
                        setSafeMode(connectionId, db, cycle[(idx + 1) % cycle.length])
                      }}
                      className="text-[8px] font-mono font-bold px-1 rounded leading-none h-4 flex items-center transition-colors"
                      style={{
                        background: curSafeMode === 'read_only' ? 'rgba(86,156,214,0.2)' : curSafeMode === 'safe' ? 'rgba(78,201,176,0.2)' : 'rgba(244,135,113,0.2)',
                        color: curSafeMode === 'read_only' ? 'var(--c-blue)' : curSafeMode === 'safe' ? 'var(--c-teal)' : 'var(--c-red)',
                      }}
                    >
                      {curSafeMode === 'read_only' ? 'READ' : curSafeMode === 'safe' ? 'SAFE' : 'FULL'}
                    </button>
                  )}
                </div>
              )}
            </div>
            </div>

            {ds?.expanded && ds.tables && (
              <div className="ml-4">
                {(() => {
                  const maxSize = Math.max(...ds.tables.map((tbl) => tbl.sizeBytes ?? 0))
                  return ds.tables.map((tbl) => {
                  const tKey = `${db}.${tbl.name}`
                  const ts = tableStates[tKey]
                  const isView = tbl.tableType !== 'BASE TABLE'
                  const sz = tbl.sizeBytes ?? 0
                  const barPct = maxSize > 0 && sz > 0 ? Math.max(3, (sz / maxSize) * 100) : 0
                  return (
                    <div key={tbl.name}>
                      <div
                        className="flex items-center gap-1 px-2 py-0.5 cursor-pointer rounded mx-1 hover:bg-vs-hover group"
                        onClick={() => toggleTable(db, tbl.name)}
                        onDoubleClick={() => connectionId && onTableSelect?.(connectionId, db, tbl.name)}
                        title={t('schema.dblClickOpenTable')}
                      >
                        {ts?.loading
                          ? <Loader2 size={12} className="animate-spin text-vs-statusBar shrink-0" />
                          : ts?.expanded
                            ? <ChevronDown size={12} className="text-vs-textDim shrink-0" />
                            : <ChevronRight size={12} className="text-vs-textDim shrink-0" />
                        }
                        {isView
                          ? <Eye size={13} className="text-[var(--c-steel)] shrink-0" />
                          : <Table2 size={13} className="text-[var(--c-steel)] shrink-0" />
                        }
                        <span className="truncate text-vs-text flex-1 min-w-0">{tbl.name}</span>
                        {sz > 0 && (
                          <div className="flex items-center gap-1.5 shrink-0 ml-1">
                            <span className={`text-[10px] font-mono w-[52px] text-right tabular-nums ${sizeTextClass(sz)}`}>
                              {fmtBytes(sz)}
                            </span>
                            <div className="w-10 h-[3px] rounded-full overflow-hidden" style={{ backgroundColor: 'color-mix(in srgb, var(--vs-text) 8%, transparent)' }}>
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${barPct}%`, backgroundColor: sizeBarColor(sz) }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {ts?.expanded && ts.columns && (
                        <div className="ml-8">
                          {ts.columns.map((col) => (
                            <div
                              key={col.name}
                              className="flex items-center gap-1 px-2 py-0.5 text-xs text-vs-textDim hover:bg-vs-hover rounded mx-1 cursor-default"
                              title={`${col.key === 'PRI' ? 'Primary Key · ' : col.key === 'UNI' ? `Unique · ${col.indexName ?? ''} · ` : col.key === 'MUL' ? (col.refTable ? `FK → ${col.refTable} · ${col.indexName ?? 'Index'} · ` : `${col.indexName ?? 'Index'} · `) : ''}${col.nullable ? 'NULL' : 'NOT NULL'}${col.extra ? ' · ' + col.extra : ''}`}
                            >
                              {col.key === 'PRI'
                                ? <KeyRound size={11} className="text-[var(--c-gold)] shrink-0" />
                                : col.key === 'UNI'
                                  ? <Key size={11} className="text-[var(--c-red)] shrink-0" />
                                  : col.key === 'MUL'
                                    ? col.refTable
                                      ? <Link2 size={11} className="text-[var(--c-teal)] shrink-0" />
                                      : <Hash size={11} className="text-[var(--c-blue)] shrink-0" />
                                    : <Columns3 size={11} className="text-vs-textDim shrink-0" />
                              }
                              <span className="truncate">{col.name}</span>
                              <span className="ml-auto text-vs-textDim opacity-60 truncate max-w-[60px]">{col.type.split('(')[0]}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                  })
                })()}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
