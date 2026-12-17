// Comment mode: press ⌘⇧K (Help > Comment on Choo Choo, or the 💬 bubble at the bottom right), click any element, type a note.
// In dev the note lands in .feedback/ for the agent iterating on the checkout; in a packaged build it opens a
// workspace on choo-choo itself, or a GitHub issue (see src/main/uiComment.ts).
// The ❓ Ask button beside it answers "what is this?" and "how do I…?" from the app's docs (src/main/uiAsk.ts):
// ask outright, or point at something first with the same picker.
import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { REMARK_PLUGINS } from './CodeBlock'
import { TARGET_LABELS, buildLabel, defaultCommentProject, showCommentBubble, type CommentInfo, type CommentResult, type CommentSubmit, type CommentTarget } from '@shared/uiComment'
import type { AskElement, AskRequest } from '@shared/uiAsk'
import { refreshState, useStore } from '../store'
import { keyLabel, mod } from '../keys'

type Bridge = {
  info(): Promise<CommentInfo>
  submit(p: CommentSubmit): Promise<CommentResult>
  ask(r: AskRequest): Promise<string>
}
const bridge = (window as unknown as { uiComment?: Bridge }).uiComment

const HINTS: Record<CommentTarget, string> = {
  local: 'Writes to .feedback/ in this checkout for the Claude Code session watching it.',
  workspace: 'Opens a new workspace on choo-choo and starts Claude on the fix. Clones the repo the first time, or your fork if you can’t push to it.',
  issue: 'Opens a prefilled GitHub issue in your browser. No screenshot is included, since issues are public.'
}
const SEND_LABEL: Record<CommentTarget, string> = {
  local: 'Send',
  workspace: 'Fix it',
  issue: 'Open issue'
}

const UI_ATTR = 'data-feedback-ui'

function componentChain(el: Element): string | null {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
  let fiber = key ? (el as unknown as Record<string, any>)[key] : null
  const names: string[] = []
  while (fiber && names.length < 4) {
    const t = fiber.type
    const name = typeof t === 'function' ? t.displayName || t.name : null
    if (name && names[names.length - 1] !== name) names.push(name)
    fiber = fiber.return
  }
  return names.length ? names.join(' < ') : null
}

function selectorFor(el: Element): string {
  const parts: string[] = []
  let cur: Element | null = el
  while (cur && cur !== document.body && parts.length < 6) {
    let part = cur.tagName.toLowerCase()
    if (cur.id) {
      parts.unshift(`${part}#${cur.id}`)
      break
    }
    const cls = [...cur.classList].filter((c) => !c.includes(':')).slice(0, 3)
    if (cls.length) part += '.' + cls.join('.')
    const parent: Element | null = cur.parentElement
    if (parent) {
      const same = [...parent.children].filter((c) => c.tagName === cur!.tagName)
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`
    }
    parts.unshift(part)
    cur = parent
  }
  return parts.join(' > ')
}

const isOurs = (el: Element | null) => !!el?.closest(`[${UI_ATTR}]`)

export function FeedbackOverlay() {
  const [active, setActive] = useState(false)
  const [hover, setHover] = useState<DOMRect | null>(null)
  const [target, setTarget] = useState<{ el: Element; rect: DOMRect } | null>(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [info, setInfo] = useState<CommentInfo | null>(null)
  const [sendTo, setSendTo] = useState<CommentTarget>('local')
  const [includeFull, setIncludeFull] = useState(true)
  // Workspace target: the project to open it in ('' for none). Defaults to the project holding choo-choo until picked.
  const [project, setProject] = useState('')
  const projectPicked = useRef(false)
  const groups = useStore((s) => s.groups)
  const projectsOn = useStore((s) => !!s.settings.experimentalProjects)
  const textRef = useRef<HTMLTextAreaElement>(null)
  // Ask: the panel above the bubbles, what the person pointed at, and the answers so far.
  const [mode, setMode] = useState<'comment' | 'ask'>('comment')
  const [askOpen, setAskOpen] = useState(false)
  const [askText, setAskText] = useState('')
  const [askEl, setAskEl] = useState<(AskElement & { rect: DOMRect }) | null>(null)
  const [askBusy, setAskBusy] = useState(false)
  const [thread, setThread] = useState<{ question: string; answer: string; failed?: boolean }[]>([])
  const askRef = useRef<HTMLTextAreaElement>(null)
  const answersRef = useRef<HTMLDivElement>(null)
  const bubbleSetting = useStore((s) => s.settings.commentBubble)

  useEffect(() => {
    void bridge?.info().then((i) => {
      setInfo(i)
      setSendTo(i.defaultTarget)
      // The whole window can show private repos and code, so packaged builds leave it out unless asked.
      setIncludeFull(!i.packaged)
    })
    // ⌘⇧K is the Help menu's accelerator; the menu forwards it here.
    const toggle = () => {
      setMode('comment')
      setAskOpen(false)
      setActive((a) => !a)
      setTarget(null)
      setHover(null)
    }
    const ask = () => openAsk()
    window.addEventListener('choo:comment-mode', toggle)
    window.addEventListener('choo:ask-mode', ask)
    return () => {
      window.removeEventListener('choo:comment-mode', toggle)
      window.removeEventListener('choo:ask-mode', ask)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (active || askOpen)) {
        // Comment mode is the top layer: Esc backs out of it and nothing underneath (dialogs, menus) sees the key.
        e.preventDefault()
        e.stopImmediatePropagation()
        if (target) setTarget(null)
        else if (active) setActive(false)
        else setAskOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, target, askOpen])

  useEffect(() => {
    answersRef.current?.scrollTo({ top: answersRef.current.scrollHeight })
  }, [thread, askBusy])

  useEffect(() => {
    if (!active || target) return
    const move = (e: MouseEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)
      setHover(el && !isOurs(el) ? el.getBoundingClientRect() : null)
    }
    const block = (e: MouseEvent) => {
      if (isOurs(e.target as Element)) return
      e.preventDefault()
      e.stopPropagation()
    }
    const click = (e: MouseEvent) => {
      if (isOurs(e.target as Element)) return
      block(e)
      const el = document.elementFromPoint(e.clientX, e.clientY)
      if (!el) return
      if (mode === 'ask') {
        setAskEl({ ...describe(el), rect: el.getBoundingClientRect() })
        setActive(false)
        setHover(null)
        setTimeout(() => askRef.current?.focus(), 0)
        return
      }
      setTarget({ el, rect: el.getBoundingClientRect() })
      setComment('')
      // Repos can be added since the overlay loaded, so look up the choo-choo checkouts again.
      if (!projectPicked.current)
        void bridge?.info().then((i) => {
          if (!projectPicked.current) setProject(defaultCommentProject(useStore.getState().groups, i.repoIds))
        })
      setTimeout(() => textRef.current?.focus(), 0)
    }
    window.addEventListener('mousemove', move, true)
    window.addEventListener('mousedown', block, true)
    window.addEventListener('mouseup', block, true)
    window.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('mousedown', block, true)
      window.removeEventListener('mouseup', block, true)
      window.removeEventListener('click', click, true)
    }
  }, [active, target, mode])

  function openAsk() {
    setMode('ask')
    setActive(false)
    setTarget(null)
    setHover(null)
    setAskOpen(true)
    setTimeout(() => askRef.current?.focus(), 0)
  }

  if (!bridge || !info) return null

  async function ask() {
    const question = askText.trim()
    if ((!question && !askEl) || askBusy || !bridge) return
    const shown = question || 'What is this and what can I do with it?'
    setAskBusy(true)
    setAskText('')
    try {
      const answer = await bridge.ask({
        question,
        element: askEl ? { component: askEl.component, selector: askEl.selector, text: askEl.text } : null,
        history: thread.filter((t) => !t.failed).map(({ question, answer }) => ({ question, answer }))
      })
      setThread((t) => [...t, { question: shown, answer }])
    } catch (err) {
      setThread((t) => [...t, { question: shown, answer: `Couldn't answer: ${String(err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, '')}`, failed: true }])
    }
    setAskBusy(false)
    setTimeout(() => askRef.current?.focus(), 0)
  }

  async function submit() {
    if (!target || !comment.trim() || !bridge) return
    setBusy(true)
    // Let the popover disappear before the screenshot is taken.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const r = target.rect
    if (sendTo === 'workspace') setToast('Opening a choo-choo workspace…')
    let hold = 2000
    try {
      const res = await bridge.submit({
        comment: comment.trim(),
        ...describe(target.el),
        rect: { x: r.x, y: r.y, width: r.width, height: r.height },
        target: sendTo,
        includeFull,
        projectId: sendTo === 'workspace' && projectsOn && groups.some((g) => g.id === project) ? project : undefined
      })
      if (res.target === 'workspace') {
        await refreshState()
        const st = useStore.getState()
        st.selectWorkspace(res.workspaceId)
        st.setActiveChat(res.workspaceId, res.chatId)
        setToast(`✓ Opened workspace ${res.branch}`)
        setActive(false)
        hold = 4000
      } else if (res.target === 'issue') {
        setToast('✓ Issue opened in your browser.')
        setActive(false)
        hold = 5000
      } else setToast('Sent to Claude')
    } catch (err) {
      setToast(`Failed: ${String(err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, '')}`)
      hold = 6000
    }
    setBusy(false)
    setTarget(null)
    setTimeout(() => setToast(null), hold)
  }

  const box = target?.rect ?? hover ?? (askOpen && !active ? askEl?.rect : null)
  const picking = active && mode === 'ask'
  const showBubbles = showCommentBubble({ setting: bubbleSetting, active, toast: !!toast }) || askOpen
  const popTop = target ? Math.min(target.rect.bottom + 8, window.innerHeight - 270) : 0
  const popLeft = target ? Math.min(Math.max(8, target.rect.left), window.innerWidth - 336) : 0

  return (
    <div {...{ [UI_ATTR]: '' }}>
      {(active || askOpen) && box && (
        <div
          style={{
            position: 'fixed',
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
            outline: '2px solid #f59e0b',
            background: 'rgba(245,158,11,0.12)',
            pointerEvents: 'none',
            zIndex: 2147483646,
            borderRadius: 2
          }}
        />
      )}
      {target && !busy && (
        <div
          style={{
            position: 'fixed',
            top: popTop,
            left: popLeft,
            width: 320,
            zIndex: 2147483647,
            background: '#262321',
            border: '1px solid #f59e0b',
            borderRadius: 8,
            padding: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            font: '13px system-ui',
            color: '#eee'
          }}
        >
          <textarea
            ref={textRef}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter' && (mod(e) || !e.shiftKey)) {
                e.preventDefault()
                void submit()
              } else if (e.key === 'Escape') setTarget(null)
            }}
            placeholder="What should change here? (Enter to send, Shift+Enter for a new line, Esc to cancel)"
            rows={4}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              background: '#1a1817',
              color: '#eee',
              border: '1px solid #444',
              borderRadius: 6,
              padding: 6,
              resize: 'vertical',
              font: 'inherit'
            }}
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 6,
              fontSize: 12,
              color: '#aaa'
            }}
          >
            <span>Send to</span>
            <select value={sendTo} onChange={(e) => setSendTo(e.target.value as CommentTarget)} style={field}>
              {info.targets.map((t) => (
                <option key={t} value={t}>
                  {TARGET_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div
            style={{
              fontSize: 11,
              color: '#999',
              marginTop: 4,
              lineHeight: 1.35
            }}
          >
            {HINTS[sendTo]}
          </div>
          {sendTo === 'workspace' && projectsOn && groups.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12, color: '#aaa' }}>
              <span>Project</span>
              <select
                value={groups.some((g) => g.id === project) ? project : ''}
                onChange={(e) => {
                  projectPicked.current = true
                  setProject(e.target.value)
                }}
                style={field}
              >
                <option value="">No project</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {sendTo !== 'local' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginTop: 6,
                fontSize: 11,
                color: '#bbb',
                flexWrap: 'wrap'
              }}
            >
              {sendTo === 'workspace' && <span style={chip}>element screenshot</span>}
              {sendTo === 'workspace' && (
                <label style={{ ...chip, cursor: 'pointer' }} title="The whole window can show other repos and code">
                  <input
                    type="checkbox"
                    checked={includeFull}
                    onChange={(e) => setIncludeFull(e.target.checked)}
                    style={{ margin: '0 4px 0 0', verticalAlign: -1 }}
                  />
                  whole window
                </label>
              )}
              <span style={chip}>{buildLabel(info)}</span>
            </div>
          )}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              marginTop: 8
            }}
          >
            <button onClick={() => setTarget(null)} style={btn(false)}>
              Cancel
            </button>
            <button onClick={() => void submit()} disabled={!comment.trim()} style={btn(true)}>
              {SEND_LABEL[sendTo]}
            </button>
          </div>
        </div>
      )}
      {askOpen && !picking && (
        <div
          style={{
            position: 'fixed',
            right: 12,
            bottom: 52,
            width: 380,
            maxHeight: '70vh',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 2147483647,
            background: '#262321',
            border: '1px solid #f59e0b',
            borderRadius: 8,
            padding: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            font: '13px system-ui',
            color: '#eee'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontSize: 12, color: '#aaa' }}>
            <span style={{ flex: 1 }}>Ask how Choo Choo works</span>
            {thread.length > 0 && (
              <button onClick={() => setThread([])} style={btn(false)} title="Start over">
                Clear
              </button>
            )}
            <button onClick={() => setAskOpen(false)} style={btn(false)} title="Close (Esc)">
              ✕
            </button>
          </div>
          {(thread.length > 0 || askBusy) && (
            <div ref={answersRef} style={{ overflowY: 'auto', minHeight: 0, flex: '0 1 auto', marginBottom: 8, lineHeight: 1.45 }}>
              {thread.map((t, i) => (
                <div key={i} style={{ marginBottom: 10 }}>
                  <div style={{ color: '#f59e0b', fontWeight: 600, marginBottom: 2 }}>{t.question}</div>
                  <div style={{ color: t.failed ? '#f87171' : '#ddd' }}>
                    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MD}>
                      {t.answer}
                    </ReactMarkdown>
                  </div>
                </div>
              ))}
              {askBusy && <div style={{ color: '#999' }}>Reading the docs…</div>}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontSize: 11, color: '#bbb', flexWrap: 'wrap' }}>
            {askEl ? (
              <span style={{ ...chip, display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' }} title={askEl.selector}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>About: {askEl.component?.split(' < ')[0] ?? askEl.selector.split(' > ').pop()}</span>
                <button onClick={() => setAskEl(null)} style={{ background: 'none', border: 'none', color: '#bbb', cursor: 'pointer', padding: 0 }} title="Ask about the whole app">
                  ✕
                </button>
              </span>
            ) : (
              <span style={chip}>About: the whole app</span>
            )}
            <button
              onClick={() => {
                setMode('ask')
                setActive(true)
                setTarget(null)
              }}
              style={btn(false)}
              title="Click any part of the app to ask about it"
            >
              🎯 Point at something
            </button>
          </div>
          <textarea
            ref={askRef}
            value={askText}
            onChange={(e) => setAskText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter' && (mod(e) || !e.shiftKey)) {
                e.preventDefault()
                void ask()
              } else if (e.key === 'Escape') setAskOpen(false)
            }}
            placeholder={askEl ? 'What does this do? (Enter to ask)' : 'How do I…? Where is…? (Enter to ask)'}
            rows={2}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              background: '#1a1817',
              color: '#eee',
              border: '1px solid #444',
              borderRadius: 6,
              padding: 6,
              resize: 'vertical',
              font: 'inherit'
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
            <span style={{ flex: 1, fontSize: 11, color: '#999' }}>Answered by Claude from Choo Choo's docs.</span>
            <button onClick={() => void ask()} disabled={askBusy || (!askText.trim() && !askEl)} style={btn(true)}>
              Ask
            </button>
          </div>
        </div>
      )}
      {showBubbles && (
        <div style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 2147483647, display: 'flex', gap: 6, alignItems: 'center' }}>
          {!(active && mode === 'comment') && (
            <button
              onClick={() => {
                if (picking) setActive(false)
                else if (askOpen) setAskOpen(false)
                else openAsk()
              }}
              title="Ask how something in Choo Choo works"
              data-tour="ask-button"
              style={{ ...btn(askOpen || picking), borderRadius: 999, padding: '6px 12px', opacity: askOpen || picking ? 1 : 0.7 }}
            >
              {picking ? 'Click something to ask about · Esc to go back' : '❓ Ask'}
            </button>
          )}
          {!picking && (
            <button
              onClick={() => {
                setMode('comment')
                setAskOpen(false)
                setActive((a) => !a)
                setTarget(null)
                setHover(null)
              }}
              title={keyLabel('Comment mode (⌘⇧K)')}
              style={{
                ...btn(active),
                borderRadius: 999,
                padding: '6px 12px',
                opacity: active ? 1 : 0.7
              }}
            >
              {toast ?? (active ? 'Click something to comment · Esc to exit' : keyLabel('💬 Comment ⌘⇧K'))}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** The fields comment mode and Ask both send about a clicked element. */
function describe(el: Element): AskElement {
  return {
    selector: selectorFor(el),
    component: componentChain(el),
    text: (el as HTMLElement).innerText?.slice(0, 300) ?? ''
  }
}

const MD = {
  p: (p: { children?: React.ReactNode }) => <p style={{ margin: '0 0 6px' }}>{p.children}</p>,
  ul: (p: { children?: React.ReactNode }) => <ul style={{ margin: '0 0 6px', paddingLeft: 18, listStyle: 'disc' }}>{p.children}</ul>,
  ol: (p: { children?: React.ReactNode }) => <ol style={{ margin: '0 0 6px', paddingLeft: 18, listStyle: 'decimal' }}>{p.children}</ol>,
  code: (p: { children?: React.ReactNode }) => <code style={{ background: '#3a3633', borderRadius: 3, padding: '0 3px', fontSize: 12 }}>{p.children}</code>,
  // Only web links, opened in the browser. The README's relative links (docs/…) would navigate the app window.
  a: (p: { children?: React.ReactNode; href?: string }) =>
    p.href && /^https?:\/\//.test(p.href) ? (
      <a
        href={p.href}
        onClick={(e) => {
          e.preventDefault()
          void window.api.openExternal(p.href!)
        }}
        style={{ color: '#f59e0b', cursor: 'pointer' }}
      >
        {p.children}
      </a>
    ) : (
      <span>{p.children}</span>
    ),
  // README GIF paths don't resolve inside the app.
  img: () => null
}

const field: React.CSSProperties = {
  background: '#1a1817',
  color: '#eee',
  border: '1px solid #444',
  borderRadius: 5,
  padding: '2px 4px',
  font: '12px system-ui'
}
const chip: React.CSSProperties = {
  background: '#3a3633',
  borderRadius: 4,
  padding: '2px 6px'
}

function btn(primary: boolean): React.CSSProperties {
  return {
    background: primary ? '#f59e0b' : '#3a3633',
    color: primary ? '#1a1817' : '#eee',
    border: 'none',
    borderRadius: 6,
    padding: '4px 10px',
    font: '600 12px system-ui',
    cursor: 'pointer'
  }
}
