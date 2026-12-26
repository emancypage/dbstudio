import React, { useState } from 'react'
import { X, Loader2, CheckCircle2, XCircle, ChevronDown, ChevronRight, FolderOpen, Plus, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConnectionConfig, DbType, SSHConfig } from '@shared/types'
import { useTags } from '@renderer/context/TagsContext'
import { TagMark, TagIconPicker } from '@renderer/components/common/TagChip'

interface Props {
  initial?: ConnectionConfig
  onSave: (config: ConnectionConfig) => Promise<void>
  onClose: () => void
}

const DB_TYPES: { value: DbType; label: string; defaultPort: number }[] = [
  { value: 'mysql',    label: 'MySQL',      defaultPort: 3306 },
  { value: 'postgres', label: 'PostgreSQL', defaultPort: 5432 },
  { value: 'sqlite',   label: 'SQLite',     defaultPort: 0 },
]

const EMPTY_SSH: SSHConfig = { host: '', port: 22, user: '', authType: 'password', password: '', keyPath: '', passphrase: '' }

function makeEmpty(): Omit<ConnectionConfig, 'id' | 'createdAt'> {
  return { type: 'mysql', name: '', host: 'localhost', port: 3306, user: 'root', password: '', database: '', filePath: '', tags: [], ssh: undefined }
}

type TestState = 'idle' | 'loading' | 'ok' | 'error'

export default function ConnectionModal({ initial, onSave, onClose }: Props) {
  const { t } = useTranslation()
  const { tags, addTag, deleteTag, setTagIcon } = useTags()

  const [form, setForm] = useState<Omit<ConnectionConfig, 'id' | 'createdAt'>>(() => {
    if (!initial) return makeEmpty()
    return { ...makeEmpty(), ...initial, tags: initial.tags ?? [] }
  })
  const [sshEnabled, setSshEnabled] = useState(!!initial?.ssh)
  const [sshForm, setSshForm] = useState<SSHConfig>(initial?.ssh ?? EMPTY_SSH)
  const [sshOpen, setSshOpen] = useState(!!initial?.ssh)
  const [saving, setSaving] = useState(false)
  const [testState, setTestState] = useState<TestState>('idle')
  const [testMsg, setTestMsg] = useState('')

  // new tag form state
  const [showNewTag, setShowNewTag] = useState(false)
  const [newTagLabel, setNewTagLabel] = useState('')
  const [newTagColor, setNewTagColor] = useState('#569cd6')
  const [newTagIcon, setNewTagIcon] = useState<string | null>(null)
  const [iconPickerFor, setIconPickerFor] = useState<string | null>(null)

  const type = form.type ?? 'mysql'
  const isSQLite = type === 'sqlite'
  const hasSsh = !isSQLite
  const isOpenSsh = hasSsh && sshEnabled && sshForm.authType === 'openssh'
  const missingSshHost = isOpenSsh && !sshForm.host.trim()

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((p) => ({ ...p, [key]: value }))
    setTestState('idle')
  }

  function setSsh<K extends keyof SSHConfig>(key: K, value: SSHConfig[K]) {
    setSshForm((p) => ({ ...p, [key]: value }))
    setTestState('idle')
  }

  function handleTypeChange(t: DbType) {
    const info = DB_TYPES.find((d) => d.value === t)!
    setForm((p) => ({ ...p, type: t, port: t !== 'sqlite' ? info.defaultPort : p.port }))
    if (t === 'sqlite') { setSshEnabled(false); setSshOpen(false) }
    setTestState('idle')
  }

  function toggleTag(key: string) {
    const cur = form.tags ?? []
    set('tags', cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key])
  }

  async function saveNewTag() {
    if (!newTagLabel.trim()) return
    const tag = addTag(newTagLabel, newTagColor, newTagIcon ?? undefined)
    set('tags', [...(form.tags ?? []), tag.key])
    setNewTagLabel('')
    setNewTagColor('#569cd6')
    setNewTagIcon(null)
    setShowNewTag(false)
  }

  async function pickFile(mode: 'sqlite' | 'sshkey') {
    const path = await window.api.connections.pickFile(mode)
    if (!path) return
    if (mode === 'sqlite') set('filePath', path)
    else setSsh('keyPath', path)
  }

  async function handleTest() {
    setTestState('loading')
    setTestMsg('')
    const result = await window.api.connections.test(buildConfig())
    setTestState(result.success ? 'ok' : 'error')
    setTestMsg(result.message + (result.latencyMs ? ` (${result.latencyMs} ${t('results.ms')})` : ''))
  }

  function buildConfig(): Omit<ConnectionConfig, 'id' | 'createdAt'> {
    const base = { ...form }
    base.ssh = isOpenSsh
      ? { authType: 'openssh', host: sshForm.host.trim(), port: 22, user: '' }
      : sshEnabled && hasSsh ? { ...sshForm } : undefined
    return base
  }

  async function handleSave() {
    if (!canSave()) return
    setSaving(true)
    await onSave({ ...buildConfig(), id: initial?.id ?? '', createdAt: initial?.createdAt ?? '' })
    setSaving(false)
    onClose()
  }

  function canSave(): boolean {
    if (!form.name.trim() || missingSshHost) return false
    if (isSQLite) return !!(form.filePath?.trim())
    return !!(form.host.trim() && form.user.trim())
  }

  const selectedTags = form.tags ?? []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-[520px] max-h-[90vh] flex flex-col bg-vs-sidebar border border-vs-border rounded shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-vs-border shrink-0">
          <span className="text-sm font-semibold text-vs-text">
            {initial ? t('connections.editConnection') : t('connections.newConnection')}
          </span>
          <button onClick={onClose} className="text-vs-textDim hover:text-vs-text"><X size={16} /></button>
        </div>

        {/* Children must not shrink, otherwise overflow-hidden blocks (SSH) get clipped instead of the body scrolling */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-3 [&>*]:shrink-0">
          {/* DB type */}
          <div className="flex gap-2">
            {DB_TYPES.map((t) => (
              <button key={t.value} type="button" onClick={() => handleTypeChange(t.value)}
                className={`flex-1 py-1.5 text-xs rounded border transition-colors ${
                  type === t.value
                    ? 'border-vs-statusBar bg-vs-statusBar/10 text-vs-text'
                    : 'border-vs-border text-vs-textDim hover:border-vs-textDim hover:text-vs-text'
                }`}>
                {t.label}
              </button>
            ))}
          </div>

          {/* Name */}
          <Field label={t('connections.name')} required>
            <input type="text" placeholder={t('connections.myServer')} value={form.name} onChange={(e) => set('name', e.target.value)} />
          </Field>

          {/* SQLite or MySQL/PG fields */}
          {isSQLite ? (
            <Field label={t('connections.filePath')} required>
              <div className="flex gap-2">
                <input type="text" placeholder="/path/to/database.db" value={form.filePath ?? ''}
                  onChange={(e) => set('filePath', e.target.value)} className="flex-1" />
                <button type="button" onClick={() => pickFile('sqlite')}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs bg-vs-input hover:bg-vs-hover text-vs-text rounded border border-vs-border transition-colors shrink-0">
                  <FolderOpen size={13} /> {t('connections.browseFile')}
                </button>
              </div>
            </Field>
          ) : (
            <>
              <div className="flex gap-3">
                <Field label={t('connections.host')} required className="flex-1">
                  <input type="text" placeholder="localhost" value={form.host} onChange={(e) => set('host', e.target.value)} />
                </Field>
                <Field label={t('connections.port')} required className="w-24">
                  <input type="number" value={form.port} onChange={(e) => set('port', Number(e.target.value))} />
                </Field>
              </div>
              <Field label={t('connections.user')} required>
                <input type="text" placeholder="root" value={form.user} onChange={(e) => set('user', e.target.value)} />
              </Field>
              <Field label={t('connections.password')}>
                <input type="password" placeholder="••••••••" value={form.password} onChange={(e) => set('password', e.target.value)} />
              </Field>
              <Field label={t('connections.database')}>
                <input type="text" placeholder={type === 'postgres' ? 'postgres' : t('connections.optional')}
                  value={form.database ?? ''} onChange={(e) => set('database', e.target.value)} />
              </Field>
            </>
          )}

          {/* Tags */}
          <div className="flex flex-col gap-2">
            <label className="text-xs text-vs-textDim">{t('connections.tags')}</label>
            <div className="flex gap-2 flex-wrap items-center">
              {tags.map((tag) => {
                const sel = selectedTags.includes(tag.key)
                return (
                  <div key={tag.key} className="relative group/tag flex items-center">
                    <button
                      type="button"
                      onClick={() => toggleTag(tag.key)}
                      onContextMenu={(e) => { e.preventDefault(); setIconPickerFor(iconPickerFor === tag.key ? null : tag.key) }}
                      title={t('connections.tagIconHint')}
                      className="flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border transition-all"
                      style={sel ? {
                        backgroundColor: tag.color + '30',
                        borderColor: tag.color + '90',
                        color: 'var(--g-e0e0e0)',
                      } : {
                        backgroundColor: 'transparent',
                        borderColor: 'var(--g-3a3a3a)',
                        color: 'var(--g-858585)',
                      }}
                    >
                      <span className="flex items-center" style={{ color: tag.color }}><TagMark icon={tag.icon} size={11} /></span>
                      {tag.label}
                      {sel && <Check size={10} className="shrink-0" style={{ color: tag.color }} />}
                    </button>
                    {/* icon picker for an existing tag (right-click) */}
                    {iconPickerFor === tag.key && (
                      <div className="absolute left-0 top-full mt-1 z-20 w-[196px] p-1.5 rounded border border-vs-border bg-vs-sidebar shadow-2xl"
                        onMouseLeave={() => setIconPickerFor(null)}>
                        <div className="text-[10px] text-vs-textDim px-0.5 pb-1">{t('connections.tagIcon')} · {tag.label}</div>
                        <TagIconPicker value={tag.icon} color={tag.color} noneTitle={t('connections.tagIconNone')}
                          onChange={(icon) => { setTagIcon(tag.key, icon); setIconPickerFor(null) }} />
                      </div>
                    )}
                    {/* delete button for custom tags */}
                    {tag.custom && !sel && (
                      <button
                        type="button"
                        onClick={() => deleteTag(tag.key)}
                        title={t('connections.deleteTag')}
                        className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-vs-input border border-vs-border
                          text-vs-textDim hover:text-red-400 items-center justify-center hidden group-hover/tag:flex"
                        style={{ fontSize: 8, lineHeight: 1 }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                )
              })}

              {/* Add new tag button */}
              {!showNewTag && (
                <button type="button" onClick={() => setShowNewTag(true)}
                  className="flex items-center gap-1 px-2 py-1 text-xs rounded border border-dashed border-vs-border text-vs-textDim hover:border-vs-textDim hover:text-vs-text transition-colors">
                  <Plus size={11} /> {t('connections.addTag')}
                </button>
              )}
            </div>

            {/* Inline new tag form */}
            {showNewTag && (
              <div className="flex flex-col gap-2 mt-1 p-2 rounded border border-vs-border bg-vs-input">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={newTagColor}
                  onChange={(e) => setNewTagColor(e.target.value)}
                  className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent p-0"
                  style={{ padding: 0 }}
                />
                <input
                  type="text"
                  placeholder={t('connections.tagName')}
                  value={newTagLabel}
                  onChange={(e) => setNewTagLabel(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveNewTag(); if (e.key === 'Escape') setShowNewTag(false) }}
                  autoFocus
                  className="flex-1 bg-transparent border-none outline-none text-xs text-vs-text placeholder:text-vs-textDim"
                />
                <button type="button" onClick={saveNewTag} disabled={!newTagLabel.trim()}
                  className="px-2 py-1 text-xs bg-vs-statusBar/80 hover:bg-vs-statusBar text-white rounded disabled:opacity-40 transition-colors">
                  {t('connections.addTagBtn')}
                </button>
                <button type="button" onClick={() => setShowNewTag(false)}
                  className="text-vs-textDim hover:text-vs-text">
                  <X size={13} />
                </button>
              </div>
              <TagIconPicker value={newTagIcon} color={newTagColor} noneTitle={t('connections.tagIconNone')} onChange={setNewTagIcon} />
              </div>
            )}

            {/* Selected tags preview */}
            {selectedTags.length > 0 && (
              <div className="flex gap-1.5 flex-wrap">
                {selectedTags.map((key) => {
                  const tag = tags.find((t) => t.key === key)
                  if (!tag) return null
                  return (
                    <span key={key} className="flex items-center gap-1 px-2 py-0.5 rounded text-white text-[10px] font-mono font-bold"
                      style={{ backgroundColor: tag.color }}>
                      <TagMark icon={tag.icon} size={9} />
                      {tag.label}
                      <button type="button" onClick={() => toggleTag(key)}
                        className="opacity-70 hover:opacity-100 ml-0.5" style={{ fontSize: 10 }}>×</button>
                    </span>
                  )
                })}
              </div>
            )}
          </div>

          {/* SSH tunnel */}
          {hasSsh && (
            <div className="border border-vs-border rounded overflow-hidden">
              <button type="button"
                onClick={() => {
                  if (!sshEnabled) { setSshEnabled(true); setSshOpen(true) }
                  else setSshOpen((v) => !v)
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-vs-textDim hover:text-vs-text hover:bg-vs-hover transition-colors">
                {sshOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span className="flex-1 text-left">{t('connections.sshTunnel')}</span>
                {sshEnabled && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--c-teal)_20%,transparent)] text-[var(--c-teal)]">{t('connections.sshEnabled')}</span>
                )}
              </button>

              {sshOpen && (
                <div className="px-3 pb-3 pt-1 flex flex-col gap-2 bg-vs-bg/50 border-t border-vs-border">
                  <div className="flex gap-2 items-center mb-1">
                    <label className="text-xs text-vs-textDim flex-1">{t('connections.enableSshTunnel')}</label>
                    <button type="button" onClick={() => setSshEnabled((v) => !v)}
                      className={`w-9 h-5 rounded-full transition-colors relative ${sshEnabled ? 'bg-[var(--c-teal)]' : 'bg-vs-border'}`}>
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${sshEnabled ? 'left-4' : 'left-0.5'}`} />
                    </button>
                  </div>
                  {sshEnabled && (
                    <>
                      <div className="flex flex-col gap-1">
                        <label className="text-xs text-vs-textDim">{t('connections.sshAuth')}</label>
                        <div className="flex gap-2">
                          {([
                            ['password', t('connections.sshPassword')],
                            ['key', t('connections.sshKey')],
                            ['openssh', 'OpenSSH (YubiKey)'],
                          ] as const).map(([authType, label]) => (
                            <button key={authType} type="button" onClick={() => setSsh('authType', authType)}
                              className={`flex-1 py-1 text-xs rounded border transition-colors ${sshForm.authType === authType ? 'border-vs-statusBar bg-vs-statusBar/10 text-vs-text' : 'border-vs-border text-vs-textDim hover:border-vs-textDim'}`}>
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {isOpenSsh ? (
                        <>
                          <Field label={t('connections.openSshHost')} required>
                            <input type="text" placeholder="my-bastion" value={sshForm.host} onChange={(e) => setSsh('host', e.target.value)} />
                          </Field>
                          <p className="text-xs text-vs-textDim">{t('connections.openSshHint')}</p>
                        </>
                      ) : (
                        <>
                          <div className="flex gap-3">
                            <Field label={t('connections.sshHost')} required className="flex-1">
                              <input type="text" placeholder="bastion.example.com" value={sshForm.host} onChange={(e) => setSsh('host', e.target.value)} />
                            </Field>
                            <Field label={t('connections.sshPort')} className="w-20">
                              <input type="number" value={sshForm.port} onChange={(e) => setSsh('port', Number(e.target.value))} />
                            </Field>
                          </div>
                          <Field label={t('connections.sshUser')} required>
                            <input type="text" placeholder="ubuntu" value={sshForm.user} onChange={(e) => setSsh('user', e.target.value)} />
                          </Field>
                        </>
                      )}
                      {sshForm.authType === 'password' && (
                        <Field label={t('connections.sshPassword')}>
                          <input type="password" placeholder="••••••••" value={sshForm.password ?? ''} onChange={(e) => setSsh('password', e.target.value)} />
                        </Field>
                      )}
                      {sshForm.authType === 'key' && (
                        <>
                          <Field label={t('connections.sshKey')}>
                            <div className="flex gap-2">
                              <input type="text" placeholder="~/.ssh/id_rsa" value={sshForm.keyPath ?? ''} onChange={(e) => setSsh('keyPath', e.target.value)} className="flex-1" />
                              <button type="button" onClick={() => pickFile('sshkey')}
                                className="flex items-center gap-1 px-3 py-1.5 text-xs bg-vs-input hover:bg-vs-hover text-vs-text rounded border border-vs-border transition-colors shrink-0">
                                <FolderOpen size={13} />
                              </button>
                            </div>
                          </Field>
                          <Field label={t('connections.passphrase')}>
                            <input type="password" placeholder={t('connections.optional')} value={sshForm.passphrase ?? ''} onChange={(e) => setSsh('passphrase', e.target.value)} />
                          </Field>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Test result */}
          {testState !== 'idle' && (
            <div className={`flex items-center gap-2 text-xs px-3 py-2 rounded ${
              testState === 'ok' ? 'bg-green-900/30 text-green-400' :
              testState === 'error' ? 'bg-red-900/30 text-red-400' : 'bg-vs-bg text-vs-textDim'
            }`}>
              {testState === 'loading' && <Loader2 size={13} className="animate-spin" />}
              {testState === 'ok' && <CheckCircle2 size={13} />}
              {testState === 'error' && <XCircle size={13} />}
              <span role="status">{testState === 'loading' ? t('connections.testing') : testMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-vs-border shrink-0">
          <button onClick={handleTest} disabled={testState === 'loading' || missingSshHost}
            className="px-3 py-1.5 text-xs bg-vs-input hover:bg-vs-hover text-vs-text rounded disabled:opacity-50 transition-colors">
            {testState === 'loading' ? t('connections.testing') : t('connections.testConnection')}
          </button>
          {testState === 'loading' && isOpenSsh && (
            <span role="status" className="text-xs text-vs-text px-2">{t('connections.touchKey')}</span>
          )}
          <div className="flex gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-xs text-vs-textDim hover:text-vs-text transition-colors">{t('common.cancel')}</button>
            <button onClick={handleSave} disabled={saving || !canSave()}
              className="px-4 py-1.5 text-xs bg-[#0e7490] hover:bg-[#0c6478] text-white rounded disabled:opacity-50 transition-colors">
              {saving ? '…' : t('connections.saveConnection')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Field({ label, required, children, className }: {
  label: string; required?: boolean; children: React.ReactNode; className?: string
}) {
  return (
    <div className={`flex flex-col gap-1 ${className ?? ''}`}>
      <label className="text-xs text-vs-textDim">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      <div className="[&_input]:w-full [&_input]:bg-vs-input [&_input]:text-vs-text [&_input]:text-sm [&_input]:px-3 [&_input]:py-1.5 [&_input]:rounded [&_input]:border [&_input]:border-vs-border [&_input:focus]:outline-none [&_input:focus]:border-vs-statusBar [&_input]:transition-colors">
        {children}
      </div>
    </div>
  )
}
