import React, { useState, useEffect, useRef } from 'react'
import { X, AlertTriangle, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

interface Props {
  title: string
  body: React.ReactNode
  confirmLabel: string
  onConfirm: () => Promise<void> | void
  onClose: () => void
}

// The word the user must type, letter by letter, to unlock the destructive button
const CONFIRM_WORD = 'delete'

/** GitHub-style confirmation for irreversible deletes. Paste and drop are blocked on purpose. */
export default function TypedConfirmModal({ title, body, confirmLabel, onConfirm, onClose }: Props) {
  const confirmText = CONFIRM_WORD
  const { t } = useTranslation()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const matches = value === confirmText

  useEffect(() => { inputRef.current?.focus() }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  async function confirm() {
    if (!matches || busy) return
    setBusy(true)
    try {
      await onConfirm()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}
    >
      <div className="w-[420px] max-w-[92vw] flex flex-col bg-vs-sidebar border border-vs-border rounded shadow-2xl">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-vs-border">
          <AlertTriangle size={14} className="text-[var(--c-red)] shrink-0" />
          <span className="text-sm font-semibold text-vs-text flex-1 truncate">{title}</span>
          <button onClick={onClose} disabled={busy} className="text-vs-textDim hover:text-vs-text disabled:opacity-30"><X size={15} /></button>
        </div>

        <div className="px-4 py-3 flex flex-col gap-3 text-xs text-vs-text">
          <div className="leading-relaxed">{body}</div>
          <label className="flex flex-col gap-1.5">
            <span className="text-vs-textDim">
              {t('queryLog.typeToConfirm')}
              <code className="ml-1 px-1.5 py-0.5 rounded bg-vs-input border border-vs-border font-mono text-[var(--c-red)] select-none">{confirmText}</code>
            </span>
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void confirm() }}
              // Must be typed by hand: no paste, drop or autofill
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              onBeforeInput={(e) => {
                const type = (e.nativeEvent as InputEvent).inputType
                if (type === 'insertFromPaste' || type === 'insertFromDrop' || type === 'insertReplacementText') e.preventDefault()
              }}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              className="w-full bg-vs-input text-vs-text font-mono text-sm px-3 py-1.5 rounded border border-vs-border focus:outline-none focus:border-[var(--c-red)] transition-colors"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-t border-vs-border">
          <button onClick={onClose} disabled={busy} className="px-3 py-1.5 text-xs text-vs-textDim hover:text-vs-text transition-colors">
            {t('common.cancel')}
          </button>
          <button
            onClick={() => void confirm()}
            disabled={!matches || busy}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs rounded text-white bg-[#a13434] hover:bg-[#b83c3c] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {busy && <Loader2 size={12} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
