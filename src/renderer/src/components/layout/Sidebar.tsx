import React, { useState, useEffect, useRef } from 'react'
import { Plus, ChevronRight, ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConnections } from '@renderer/context/ConnectionsContext'
import { useTags } from '@renderer/context/TagsContext'
import { useToast } from '@renderer/context/ToastContext'
import { useSettings } from '@renderer/context/SettingsContext'
import ConnectionModal from '@renderer/components/connections/ConnectionModal'
import SchemaTree from '@renderer/components/schema/SchemaTree'
import { TagChip, TagMark } from '@renderer/components/common/TagChip'
import type { ConnectionConfig } from '@shared/types'
import type { ActivityPanel } from './ActivityBar'

// ─── Tag color helpers ────────────────────────────────────────────────────────

// Dark theme: darkened chip with a lightened label; light theme: pale chip with a darkened label
function tagBgFg(color: string, light = document.documentElement.classList.contains('light')): { bg: string; fg: string } {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) || 0)
  const toHex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
  const towardWhite = (k: number) => rgb.map((v) => Math.min(255, v + (255 - v) * k))
  const darker = (k: number) => rgb.map((v) => v * k)
  return light
    ? { bg: toHex(towardWhite(0.82)), fg: toHex(darker(0.7)) }
    : { bg: toHex(darker(0.55)), fg: toHex(towardWhite(0.5)) }
}

// ─── Engine icon ──────────────────────────────────────────────────────────────

function EngineIcon({ type, size = 16 }: { type?: string; size?: number }) {
  const s = size
  if (type === 'postgres') {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
        <ellipse cx="12" cy="6" rx="8" ry="3" fill="#336791" opacity="0.9" />
        <path d="M4 6 V14 C4 16 8 17 12 17 C16 17 20 16 20 14 V6" stroke="#5e8db5" strokeWidth="1.4" fill="#2a4d6b" opacity="0.85" />
        <ellipse cx="12" cy="6" rx="8" ry="3" stroke="#7ba8cf" strokeWidth="1" fill="none" />
        <path d="M9 9 L9 13 M12 9 L12 13 M15 9 L15 13" stroke="#a8c8e3" strokeWidth="1" strokeLinecap="round" />
      </svg>
    )
  }
  if (type === 'sqlite') {
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
        <rect x="4" y="4" width="16" height="16" rx="2" fill="#0f80cc" opacity="0.85" />
        <path d="M7 9 C9 7 13 7 15 9 L15 15 C13 13 9 13 7 15 Z" fill="#fff" opacity="0.9" />
        <circle cx="11" cy="11" r="0.9" fill="#0f80cc" />
      </svg>
    )
  }
  // mysql (default)
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
      <path d="M3 18 C3 14 5 10 9 8 C12 6 15 6 18 8" stroke="#00758f" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M5 17 C7 13 11 11 16 12" stroke="#f29111" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <circle cx="18" cy="8" r="1.6" fill="#00758f" />
      <path d="M18 9 L20 13 L19 13 L20 16" stroke="#00758f" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// ─── Env tag ──────────────────────────────────────────────────────────────────

function EnvTag({ tagKeys }: { tagKeys?: string[] }) {
  const { getTag } = useTags()
  const { theme } = useSettings()
  if (!tagKeys || tagKeys.length === 0) return null
  return (
    <>
      {tagKeys.map((key) => {
        const tag = getTag(key)
        if (!tag) return null
        const { bg, fg } = tagBgFg(tag.color, theme === 'light')
        return <TagChip key={key} label={tag.label} bg={bg} fg={fg} icon={tag.icon} />
      })}
    </>
  )
}

// ─── SSH badge ────────────────────────────────────────────────────────────────

function SshBadge() {
  const { t } = useTranslation()
  return <TagChip label="SSH" bg="var(--c-ssh-bg)" fg="var(--c-ssh-fg)" icon="lock" title={t('connections.viaSSH')} />
}

// ─── Hover action button ──────────────────────────────────────────────────────

function HoverBtn({
  title, onClick, danger, disabled, alwaysVisible, activeColor, children,
}: {
  title: string
  onClick: (e: React.MouseEvent) => void
  danger?: boolean
  disabled?: boolean
  alwaysVisible?: boolean
  activeColor?: string
  children: React.ReactNode
}) {
  const [hov, setHov] = useState(false)
  const baseColor = activeColor ?? (danger ? 'var(--g-858585)' : 'var(--g-858585)')
  const hoverColor = danger ? 'var(--c-red)' : (activeColor ?? 'var(--g-cccccc)')
  return (
    <button
      title={title}
      disabled={disabled}
      className="disabled:opacity-40"
      onClick={(e) => { e.stopPropagation(); onClick(e) }}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        width: 22, height: 22, border: 'none',
        background: hov ? 'var(--g-3a3a3a)' : 'transparent',
        color: hov ? hoverColor : (alwaysVisible ? baseColor : 'var(--g-858585)'),
        cursor: disabled ? 'default' : 'pointer', borderRadius: 3,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'background .1s, color .1s',
      }}
    >
      {children}
    </button>
  )
}

// ─── Connection card ──────────────────────────────────────────────────────────

interface ConnCardProps {
  conn: ConnectionConfig
  active: boolean
  connected: boolean
  connecting: boolean
  lost?: boolean
  expanded: boolean
  hasSchema: boolean
  onToggleExpand: () => void
  onSelect: () => void
  onConnect: (e: React.MouseEvent) => void
  onDisconnect: (e: React.MouseEvent) => void
  onEdit: (e: React.MouseEvent) => void
  onDelete: (e: React.MouseEvent) => void
  onTableSelect?: (connectionId: string, database: string, table: string) => void
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  isDragging?: boolean
  isDragOver?: boolean
}

function ConnCard({
  conn, active, connected, connecting, lost,
  expanded, hasSchema, onToggleExpand,
  onSelect, onConnect, onDisconnect, onEdit, onDelete,
  onTableSelect,
  draggable: isDraggable, onDragStart, onDragOver, onDrop, onDragEnd,
  isDragging, isDragOver,
}: ConnCardProps) {
  const { t } = useTranslation()
  const [hover, setHover] = useState(false)
  const treeRef = useRef<HTMLDivElement>(null)
  const pressInTreeRef = useRef(false)
  const { getTag } = useTags()
  const firstTag = conn.tags?.[0] ? getTag(conn.tags[0]) : undefined
  const borderColor = firstTag ? firstTag.color : 'var(--g-3c3c3c)'
  const subtitle = conn.type === 'sqlite'
    ? (conn.filePath ?? conn.name)
    : `${conn.host}:${conn.port}${conn.database ? `/${conn.database}` : ''}`

  return (
    <div
      onClick={onSelect}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      draggable={isDraggable}
      onMouseDown={(e) => { pressInTreeRef.current = !!treeRef.current?.contains(e.target as Node) }}
      onDragStart={(e) => {
        // Don't reorder cards when the drag starts inside the schema tree
        if (pressInTreeRef.current) { e.preventDefault(); return }
        onDragStart?.(e)
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      style={{
        position: 'relative',
        margin: '3px 6px',
        padding: '8px 10px 8px 26px',
        background: active ? 'var(--g-2c2f36)' : hover ? 'var(--g-2a2d32)' : 'var(--g-222226)',
        border: `1px solid ${active ? '#007acc55' : 'var(--g-2e2e2e)'}`,
        borderLeft: `3px solid ${borderColor}`,
        borderRadius: 5,
        cursor: isDragging ? 'grabbing' : 'pointer',
        opacity: isDragging ? 0.4 : 1,
        boxShadow: isDragOver
          ? `0 -2px 0 #007acc`
          : active ? '0 2px 8px rgba(0,0,0,0.35)' : 'none',
        transition: 'background .12s, box-shadow .12s',
      }}
    >
      {/* Drag handle — shown on hover for non-active cards */}
      {!active && (
        <div style={{
          position: 'absolute', left: 5, top: 0, bottom: 0,
          width: 14, display: 'flex', alignItems: 'center', justifyContent: 'center',
          opacity: hover ? 0.6 : 0, cursor: 'grab', color: 'var(--g-858585)',
          transition: 'opacity .12s',
        }}>
          <svg width="6" height="12" viewBox="0 0 6 12" fill="none">
            <circle cx="1.5" cy="2" r="1" fill="currentColor" />
            <circle cx="4.5" cy="2" r="1" fill="currentColor" />
            <circle cx="1.5" cy="6" r="1" fill="currentColor" />
            <circle cx="4.5" cy="6" r="1" fill="currentColor" />
            <circle cx="1.5" cy="10" r="1" fill="currentColor" />
            <circle cx="4.5" cy="10" r="1" fill="currentColor" />
          </svg>
        </div>
      )}

      {/* Row 1: engine + name */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <button
          title={expanded ? t('connections.collapseSchema') : t('connections.expandSchema')}
          onClick={(e) => { e.stopPropagation(); onToggleExpand() }}
          style={{
            width: 16, height: 16, marginLeft: -4, marginRight: -3, padding: 0,
            border: 'none', background: 'transparent', color: 'var(--g-858585)',
            cursor: 'pointer', borderRadius: 3, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          {expanded
            ? <ChevronDown size={13} />
            : <ChevronRight size={13} />}
        </button>
        <EngineIcon type={conn.type ?? 'mysql'} size={15} />
        {/* Host / file path is only in the tooltip to keep cards compact */}
        <span title={subtitle} style={{
          flex: 1, fontSize: 12, fontWeight: 500,
          color: active ? 'var(--g-e2e2e2)' : 'var(--g-c0c0c0)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {conn.name}
        </span>
      </div>

      {/* Row 2: env tags + ssh badge + lost badge */}
      <div style={{ marginTop: 5, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        <EnvTag tagKeys={conn.tags} />
        {conn.ssh && <SshBadge />}
        {lost && (
          <TagChip label={t('connections.lostBadge')} bg="var(--c-danger-bg)" fg="var(--c-red)" title={t('connections.connectionLost')} />
        )}
      </div>

      {connecting && conn.ssh?.authType === 'openssh' && (
        <div role="status" className="mt-1 text-xs text-vs-text">{t('connections.touchKey')}</div>
      )}

      {/* Always-visible connect/disconnect button + edit/delete */}
      <div style={{ position: 'absolute', right: 5, top: 5, display: 'flex', gap: 1 }}>
        {connecting ? (
          <div style={{
            width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" style={{ animation: 'spin 1s linear infinite' }}>
              <path d="M6 1 A5 5 0 0 1 11 6" style={{ stroke: 'var(--c-sand)' }} strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </div>
        ) : connected ? (
          <HoverBtn title={t('connections.disconnect')} onClick={onDisconnect} alwaysVisible activeColor="var(--c-red)">
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
              <rect x="1.5" y="1.5" width="3" height="7" rx="0.5" fill="currentColor"/>
              <rect x="5.5" y="1.5" width="3" height="7" rx="0.5" fill="currentColor"/>
            </svg>
          </HoverBtn>
        ) : (
          <HoverBtn title={t('connections.connect')} onClick={onConnect} alwaysVisible activeColor="var(--c-teal)">
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
              <path d="M2 1 L9 5 L2 9 Z" fill="currentColor"/>
            </svg>
          </HoverBtn>
        )}
        <HoverBtn title={t('common.edit')} onClick={onEdit} disabled={connecting}>
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
            <path d="M7 2 L10 5 L4 11 L1 11 L1 8 Z" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinejoin="round" />
          </svg>
        </HoverBtn>
        <HoverBtn title={t('common.delete')} onClick={onDelete} disabled={connecting} danger>
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
            <path d="M2 3 H10 M5 1.5 H7 M3.5 3 L4 10 H8 L8.5 3" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          </svg>
        </HoverBtn>
      </div>

      {/* Inline schema tree — any connection can be expanded */}
      {expanded && hasSchema && (
        <div
          ref={treeRef}
          onClick={(e) => e.stopPropagation()}
          style={{
          marginTop: 8,
          marginLeft: -26, marginRight: -10,
          borderTop: '1px solid var(--g-2e2e2e)',
          background: 'var(--g-1a1a1c)',
          maxHeight: 500,
          overflowY: 'auto',
        }}>
          <SchemaTree key={conn.id} connectionId={conn.id} onTableSelect={onTableSelect} />
        </div>
      )}
    </div>
  )
}

// ─── Sidebar props ────────────────────────────────────────────────────────────

interface Props {
  activePanel: ActivityPanel
  onTableSelect?: (connectionId: string, database: string, table: string) => void
}

export default function Sidebar({ activePanel, onTableSelect }: Props) {
  const { t } = useTranslation()
  const { saveConnection } = useConnections()
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<ConnectionConfig | undefined>()

  function openNew() { setEditing(undefined); setShowModal(true) }
  function openEdit(c: ConnectionConfig) { setEditing(c); setShowModal(true) }

  return (
    <div className="flex flex-col h-full bg-vs-sidebar border-r border-vs-border overflow-hidden">
      <PanelHeader title={t('sidebar.connections')} onAdd={openNew} />
      <div className="flex-1 overflow-y-auto min-h-0">
        {activePanel === 'connections' && (
          <ConnectionsPanel onEdit={openEdit} onTableSelect={onTableSelect} />
        )}
      </div>

      {showModal && (
        <ConnectionModal
          initial={editing}
          onSave={saveConnection}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  )
}

// ─── Connections panel ────────────────────────────────────────────────────────

function ConnectionsPanel({
  onEdit,
  onTableSelect,
}: {
  onEdit: (c: ConnectionConfig) => void
  onTableSelect?: (connectionId: string, database: string, table: string) => void
}) {
  const { t } = useTranslation()
  const { connections, activeConnectionId, openConnectionIds, connectingIds, lostConnectionIds, databasesByConn, deleteConnection, connect, openConnection, disconnect, reconnect } = useConnections()
  const { showToast } = useToast()
  const { theme } = useSettings()
  // Session-only: after restart only the active connection is expanded
  const [expandedIds, setExpandedIds] = useState<string[]>([])
  const { tags } = useTags()
  const [filter, setFilter] = useState<string>('all')   // 'all' or a tag key
  const [order, setOrder] = useState<string[]>([])

  // Built-in tags always get a pill; custom tags and service tags (SSH) only once a connection has them
  type Pill = { key: string; label: string; count: number; icon?: string | null; match?: (c: ConnectionConfig) => boolean
    colors?: { bg: string; fg: string; border: string } }
  const light = theme === 'light'
  const tagPill = (key: string, label: string, color: string, icon: string | null, match: (c: ConnectionConfig) => boolean): Pill => {
    const { bg, fg } = tagBgFg(color, light)
    return { key, label, icon, match, count: connections.filter(match).length, colors: { bg, fg, border: color + '55' } }
  }
  const filterPills: Pill[] = [
    { key: 'all', label: t('connections.filterAll'), count: connections.length },
    ...tags
      .map((tag) => ({ pill: tagPill(tag.key, tag.label.toLowerCase(), tag.color, tag.icon ?? null, (c) => !!c.tags?.includes(tag.key)), custom: tag.custom }))
      .filter((x) => !x.custom || x.pill.count > 0)
      .map((x) => x.pill),
    ...[{
      key: 'svc:ssh', label: 'ssh', icon: 'lock', match: (c: ConnectionConfig) => !!c.ssh,
      colors: { bg: 'var(--c-ssh-bg)', fg: 'var(--c-ssh-fg)', border: 'color-mix(in srgb, var(--c-ssh-fg) 35%, transparent)' },
    }].map((p) => ({ ...p, count: connections.filter(p.match).length })).filter((p) => p.count > 0),
  ]

  // A deleted or no-longer-used tag can't stay selected
  useEffect(() => {
    if (filter !== 'all' && !filterPills.some((p) => p.key === filter)) setFilter('all')
  }, [filter, filterPills])
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)

  // Keep order in sync with connections list
  useEffect(() => {
    setOrder((prev) => {
      const kept = prev.filter((id) => connections.some((c) => c.id === id))
      const added = connections.map((c) => c.id).filter((id) => !kept.includes(id))
      return [...kept, ...added]
    })
  }, [connections])

  // The active connection is always shown expanded when it becomes active
  useEffect(() => {
    if (!activeConnectionId) return
    setExpandedIds((prev) => prev.includes(activeConnectionId) ? prev : [...prev, activeConnectionId])
  }, [activeConnectionId])

  function notifyConnectError(conn: ConnectionConfig, err: unknown) {
    const error = err instanceof Error ? err.message : String(err)
    showToast(t('connections.connectFailed', { name: conn.name, error }), { type: 'error' })
  }

  async function handleConnect(conn: ConnectionConfig) {
    if (connectingIds.includes(conn.id)) return
    if (activeConnectionId === conn.id && openConnectionIds.includes(conn.id)) return
    try {
      lostConnectionIds.includes(conn.id) ? await reconnect(conn.id) : await connect(conn.id)
    } catch (err) {
      notifyConnectError(conn, err)
    }
  }

  async function handleToggleExpand(conn: ConnectionConfig) {
    if (expandedIds.includes(conn.id)) {
      setExpandedIds((prev) => prev.filter((id) => id !== conn.id))
      return
    }
    setExpandedIds((prev) => [...prev, conn.id])
    // Expanding a connection that isn't open yet opens it in the background,
    // without making it the active one.
    const needsOpen = !openConnectionIds.includes(conn.id) || !databasesByConn[conn.id]
    if (!needsOpen || connectingIds.includes(conn.id)) return
    try {
      await openConnection(conn.id)
    } catch (err) {
      setExpandedIds((prev) => prev.filter((id) => id !== conn.id))
      notifyConnectError(conn, err)
    }
  }

  async function handleDisconnect(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    await disconnect(id)
    setExpandedIds((prev) => prev.filter((x) => x !== id))
  }

  function handleTableSelect(connectionId: string, database: string, table: string) {
    window.api.scripts.logTableAccess(connectionId, database, table)
    onTableSelect?.(connectionId, database, table)
  }

  // Drag-and-drop for "all connections" list
  function dndHandlers(id: string) {
    return {
      draggable: true as const,
      onDragStart: (e: React.DragEvent) => {
        setDraggingId(id)
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', id)
      },
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault()
        if (id !== draggingId) setDragOverId(id)
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault()
        if (!draggingId || draggingId === id) { resetDnd(); return }
        setOrder((list) => {
          const out = [...list]
          const from = out.indexOf(draggingId)
          const to = out.indexOf(id)
          if (from === -1 || to === -1) return list
          out.splice(from, 1)
          out.splice(to, 0, draggingId)
          return out
        })
        resetDnd()
      },
      onDragEnd: resetDnd,
    }
  }

  function resetDnd() { setDraggingId(null); setDragOverId(null) }

  if (connections.length === 0) {
    return <EmptyState text={t('connections.noConnections')} sub={t('connections.noConnectionsSub')} />
  }

  const ordered = order.map((id) => connections.find((c) => c.id === id)).filter(Boolean) as ConnectionConfig[]
  const pill = filterPills.find((p) => p.key === filter)
  const filtered = pill?.match ? ordered.filter(pill.match) : ordered
  const activeConn = connections.find((c) => c.id === activeConnectionId)
  // Connected section: the active connection first (always visible), then every
  // other open or lost connection in the user's order.
  const isConnectedSection = (id: string) => openConnectionIds.includes(id) || lostConnectionIds.includes(id)
  const connectedConns = [
    ...(activeConn ? [activeConn] : []),
    // Connected connections are always shown, whatever the tag filter
    ...ordered.filter((c) => c.id !== activeConnectionId && isConnectedSection(c.id)),
  ]
  const otherConns = filtered.filter((c) => c.id !== activeConnectionId && !isConnectedSection(c.id))
  const anyLost = connectedConns.some((c) => lostConnectionIds.includes(c.id))

  function renderCard(c: ConnectionConfig) {
    const isActive = c.id === activeConnectionId
    return (
      <ConnCard
        key={c.id}
        conn={c}
        active={isActive}
        connected={openConnectionIds.includes(c.id)}
        connecting={connectingIds.includes(c.id)}
        lost={lostConnectionIds.includes(c.id)}
        expanded={expandedIds.includes(c.id)}
        hasSchema={!!databasesByConn[c.id]}
        onToggleExpand={() => void handleToggleExpand(c)}
        onTableSelect={handleTableSelect}
        onSelect={() => { if (!isActive) void handleConnect(c) }}
        onConnect={(e) => { e.stopPropagation(); void handleConnect(c) }}
        onDisconnect={(e) => void handleDisconnect(e, c.id)}
        onEdit={(e) => { e.stopPropagation(); onEdit(c) }}
        onDelete={(e) => { e.stopPropagation(); deleteConnection(c.id) }}
        {...(isActive ? {} : dndHandlers(c.id))}
        isDragging={draggingId === c.id}
        isDragOver={dragOverId === c.id && draggingId !== c.id}
      />
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Filter pills: All + every tag in use (built-in tags are always shown) */}
      <div style={{ display: 'flex', gap: 5, padding: '0 8px 8px', flexWrap: 'wrap' }}>
        {filterPills.map((p) => {
          const sel = filter === p.key
          const c = p.colors ?? { bg: 'var(--g-3a3a3a)', fg: 'var(--g-cccccc)', border: 'var(--g-555555)' }
          return (
            <button
              key={p.key}
              onClick={() => setFilter(p.key)}
              style={{
                padding: '3px 8px', borderRadius: 10,
                background: sel ? c.bg : 'transparent',
                color: sel ? c.fg : 'var(--g-6e6e6e)',
                border: `1px solid ${sel ? c.border : 'var(--g-303030)'}`,
                fontSize: 10, fontFamily: 'monospace', fontWeight: 600,
                cursor: 'pointer', letterSpacing: 0.3,
                display: 'flex', alignItems: 'center', gap: 4,
                transition: 'background .1s, color .1s',
              }}
            >
              {p.icon !== undefined && <TagMark icon={p.icon} size={8} />}
              {p.label}
              <span style={{ fontSize: 9, opacity: 0.65 }}>{p.count}</span>
            </button>
          )
        })}
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 pb-2">
        {/* ── Connected (top) ── */}
        {connectedConns.length > 0 && (
          <div style={{
            paddingBottom: 6,
            borderBottom: '1px solid var(--g-2e2e2e)',
            background: 'linear-gradient(to bottom, rgba(0,122,204,0.07), transparent)',
            marginBottom: 4,
          }}>
            <div style={{
              padding: '4px 14px 3px',
              fontSize: 9, color: 'var(--g-606060)',
              letterSpacing: 0.7, fontWeight: 700, textTransform: 'uppercase',
              display: 'flex', alignItems: 'center', gap: 6,
            }}>
              {anyLost ? (
                <span style={{
                  width: 5, height: 5, borderRadius: 999, background: 'var(--c-red)',
                  boxShadow: '0 0 0 2px color-mix(in srgb, var(--c-red) 18.8%, transparent)', flexShrink: 0,
                }} />
              ) : (
                <span style={{
                  width: 5, height: 5, borderRadius: 999, background: 'var(--c-teal)',
                  boxShadow: '0 0 0 2px color-mix(in srgb, var(--c-teal) 18.8%, transparent)', flexShrink: 0,
                }} />
              )}
              {t('connections.connectedConnections')}
              <span style={{ opacity: 0.55, marginLeft: 2 }}>{connectedConns.length}</span>
            </div>
            {connectedConns.map(renderCard)}
          </div>
        )}

        {/* ── All connections ── */}
        {otherConns.length > 0 && (
          <>
            <div style={{
              padding: '4px 14px 5px',
              fontSize: 9, color: 'var(--g-606060)',
              letterSpacing: 0.7, fontWeight: 700, textTransform: 'uppercase',
              display: 'flex', alignItems: 'center', gap: 5,
            }}>
              {t('connections.allConnections')}
              <span style={{ opacity: 0.55, marginLeft: 2 }}>{otherConns.length}</span>
            </div>

            {otherConns.map(renderCard)}
          </>
        )}

        {/* No results for current filter */}
        {filtered.length === 0 && filter !== 'all' && (
          <EmptyState text={t('connections.noFilterConnections', { filter: filterPills.find((p) => p.key === filter)?.label ?? filter })} sub={t('connections.noFilterConnectionsSub')} />
        )}
      </div>
    </div>
  )
}

// ─── Panel header ─────────────────────────────────────────────────────────────

function PanelHeader({ title, onAdd }: { title: string; onAdd?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center justify-between px-4 py-2 h-9 shrink-0">
      <span className="text-xs font-semibold uppercase tracking-widest text-vs-textDim">{title}</span>
      {onAdd && (
        <button onClick={onAdd} title={t('connections.add')} className="text-vs-textDim hover:text-vs-text transition-colors">
          <Plus size={16} />
        </button>
      )}
    </div>
  )
}

// ─── Empty state ──────────────────────────────────────────────────────────────

function EmptyState({ text, sub }: { text: string; sub: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center gap-1 px-4">
      <span className="text-sm text-vs-textDim">{text}</span>
      <span className="text-xs text-vs-textDim opacity-60">{sub}</span>
    </div>
  )
}

