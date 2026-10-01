import React, { createContext, useContext, useState, useCallback } from 'react'

export interface Tag {
  key: string
  label: string
  color: string
  custom?: boolean
  icon?: string          // name from TAG_ICONS; undefined → dot
}

export const BUILTIN_TAGS: Tag[] = [
  { key: 'prod',  label: 'PROD',  color: '#a13434' },
  { key: 'dev',   label: 'DEV',   color: '#b88a3e' },
  { key: 'local', label: 'LOCAL', color: '#007acc' },
]

const LS_KEY = 'dbstudio:customTags'
// Icons chosen for built-in tags (custom tags keep their icon on the tag itself)
const LS_ICONS = 'dbstudio:tagIcons'
const DEFAULT_COLOR = '#569cd6'

function readJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T ?? fallback } catch { return fallback }
}

// Tag colors are data (parsed as hex elsewhere); repair anything that isn't #rrggbb
function readCustom(): Tag[] {
  return readJson<Tag[]>(LS_KEY, []).map((t) => /^#[0-9a-f]{6}$/i.test(t.color) ? t : { ...t, color: DEFAULT_COLOR })
}

interface TagsCtx {
  tags: Tag[]
  addTag: (label: string, color: string, icon?: string) => Tag
  deleteTag: (key: string) => void
  setTagIcon: (key: string, icon: string | null) => void
  getTag: (key: string) => Tag | undefined
}

const Ctx = createContext<TagsCtx | null>(null)

export function TagsProvider({ children }: { children: React.ReactNode }) {
  const [custom, setCustom] = useState<Tag[]>(readCustom)
  const [builtinIcons, setBuiltinIcons] = useState<Record<string, string>>(() => readJson(LS_ICONS, {}))

  const all = [
    ...BUILTIN_TAGS.map((t) => (builtinIcons[t.key] ? { ...t, icon: builtinIcons[t.key] } : t)),
    ...custom.map((t) => ({ ...t, custom: true as const })),
  ]

  const saveCustom = (next: Tag[]) => localStorage.setItem(LS_KEY, JSON.stringify(next))

  const addTag = useCallback((label: string, color: string, icon?: string): Tag => {
    const slug = label.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || 'tag'
    const key = `${slug}-${Date.now().toString(36)}`
    const tag: Tag = { key, label: label.trim(), color, custom: true, ...(icon ? { icon } : {}) }
    setCustom((prev) => {
      const next = [...prev, tag]
      saveCustom(next)
      return next
    })
    return tag
  }, [])

  const deleteTag = useCallback((key: string) => {
    setCustom((prev) => {
      const next = prev.filter((t) => t.key !== key)
      saveCustom(next)
      return next
    })
  }, [])

  const setTagIcon = useCallback((key: string, icon: string | null) => {
    if (BUILTIN_TAGS.some((t) => t.key === key)) {
      setBuiltinIcons((prev) => {
        const next = { ...prev }
        if (icon) next[key] = icon; else delete next[key]
        localStorage.setItem(LS_ICONS, JSON.stringify(next))
        return next
      })
      return
    }
    setCustom((prev) => {
      const next = prev.map((t) => {
        if (t.key !== key) return t
        const { icon: _old, ...rest } = t
        return icon ? { ...rest, icon } : rest
      })
      saveCustom(next)
      return next
    })
  }, [])

  const getTag = useCallback((key: string) => all.find((t) => t.key === key), [all])

  return (
    <Ctx.Provider value={{ tags: all, addTag, deleteTag, setTagIcon, getTag }}>
      {children}
    </Ctx.Provider>
  )
}

export function useTags() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useTags must be used inside TagsProvider')
  return ctx
}
