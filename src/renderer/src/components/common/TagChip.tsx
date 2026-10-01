import React from 'react'
import {
  Lock, Globe, Server, Cloud, Database, Shield, FlaskConical, TestTube, Rocket, Bug,
  Home, Building2, Briefcase, User, Users, Star, Flag, Zap, Flame, Leaf, Wrench, Code, Archive, Bot,
  type LucideIcon,
} from 'lucide-react'

/** Icons a tag can use; stored by name. A tag without an icon shows a dot. */
export const TAG_ICONS: Record<string, LucideIcon> = {
  lock: Lock, globe: Globe, server: Server, cloud: Cloud, database: Database, shield: Shield,
  flask: FlaskConical, test: TestTube, rocket: Rocket, bug: Bug, home: Home, building: Building2,
  briefcase: Briefcase, user: User, users: Users, star: Star, flag: Flag, zap: Zap,
  flame: Flame, leaf: Leaf, wrench: Wrench, code: Code, archive: Archive, bot: Bot,
}

// Monospace caps sit above the line box center, so marks are lifted to line up with the text
const LIFT: React.CSSProperties = { flexShrink: 0, transform: 'translateY(-0.5px)' }

/** The tag's mark in the label color: its icon, or a dot when it has none. */
export function TagMark({ icon, size = 9 }: { icon?: string | null; size?: number }) {
  const Icon = icon ? TAG_ICONS[icon] : undefined
  if (Icon) return <Icon size={size} strokeWidth={2.5} style={{ ...LIFT, display: 'block' }} />
  const d = Math.max(4, Math.round(size / 2))
  return <span style={{ ...LIFT, width: d, height: d, borderRadius: 999, background: 'currentColor' }} />
}

/** Grid of tag icons; the first cell is "no icon" (a dot). */
export function TagIconPicker({ value, onChange, color, noneTitle }: {
  value: string | null | undefined
  onChange: (icon: string | null) => void
  color: string
  noneTitle: string
}) {
  const cell = (key: string | null, title: string) => {
    const sel = (value ?? null) === key
    return (
      <button key={key ?? 'none'} type="button" title={title} onClick={() => onChange(key)}
        className={`w-6 h-6 flex items-center justify-center rounded border transition-colors ${
          sel ? 'border-vs-statusBar bg-vs-statusBar/10' : 'border-transparent hover:bg-vs-hover'
        }`}
        style={{ color }}>
        <TagMark icon={key} size={12} />
      </button>
    )
  }
  return (
    <div className="flex flex-wrap gap-0.5">
      {cell(null, noneTitle)}
      {Object.keys(TAG_ICONS).map((k) => cell(k, k))}
    </div>
  )
}

/** Small uppercase label used for connection tags and service badges (SSH, LOST). */
export function TagChip({ label, bg, fg, icon, title }: {
  label: string
  bg: string
  fg: string
  /** icon name from TAG_ICONS, or null for a dot */
  icon?: string | null
  title?: string
}) {
  return (
    <span title={title} style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      background: bg, color: fg,
      padding: '1px 5px', borderRadius: 3,
      fontSize: 9, fontFamily: 'monospace', fontWeight: 700,
      letterSpacing: 0.5, lineHeight: 1.4, flexShrink: 0,
    }}>
      <TagMark icon={icon} />
      {label}
    </span>
  )
}
