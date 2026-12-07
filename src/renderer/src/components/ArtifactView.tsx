import { useEffect, useRef, useState } from 'react'
import { ARTIFACT_PARTITION, artifactLabel, cleanArtifactTitle, isSignInPage } from '@shared/artifacts'
import { reportError, useStore } from '../store'
import { IconArtifact, IconCheck, IconCopy, IconGlobe, IconLeft, IconRefresh, IconRight } from '../icons'

/** The minimal webview surface the pane uses. */
type WebviewEl = HTMLElement & {
  src: string
  getURL(): string
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  stop(): void
}

/** The tab or pane label for an artifact: its page title once it has loaded. */
export function useArtifactTitle(url: string): string {
  return useStore((s) => s.artifactTitles[url]) || artifactLabel(url)
}

/**
 * A live Claude artifact: claude.ai's own page in a sandboxed webview on its own signed-in session
 * (docs/prd/artifacts.md). The main process checks the webview as it attaches and keeps it on
 * claude.ai; this component only draws it and a small toolbar.
 */
export function ArtifactView({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null)
  const view = useRef<WebviewEl | null>(null)
  const session = useStore((s) => s.artifactSession)
  const [at, setAt] = useState(url)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nav, setNav] = useState({ back: false, forward: false })
  const [copied, setCopied] = useState(false)
  const [pasting, setPasting] = useState(false)
  const signIn = isSignInPage(at)

  useEffect(() => {
    const el = document.createElement('webview') as WebviewEl
    el.setAttribute('partition', ARTIFACT_PARTITION)
    // Popups reach the main process's handler, which opens artifact links as tabs and the rest in the browser.
    el.setAttribute('allowpopups', '')
    el.setAttribute('data-artifact-view', '')
    el.style.position = 'absolute'
    el.style.inset = '0'
    el.style.background = 'transparent'
    el.src = url
    const moved = (e: Event & { url?: string; isMainFrame?: boolean }) => {
      if (e.isMainFrame === false || !e.url) return
      setAt(e.url)
      setNav({ back: el.canGoBack(), forward: el.canGoForward() })
    }
    const titled = (e: Event & { title?: string }) => {
      const title = cleanArtifactTitle(e.title ?? '')
      if (!title) return
      const st = useStore.getState()
      if (st.artifactTitles[url] !== title) st.set({ artifactTitles: { ...st.artifactTitles, [url]: title } })
    }
    const failed = (e: Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean }) => {
      // -3 is a navigation the pane refused itself (it went to the browser or the sign-in window).
      if (e.isMainFrame === false || e.errorCode === -3) return
      setError(e.errorDescription || "The page didn't load.")
    }
    const start = () => (setLoading(true), setError(null))
    const stop = () => setLoading(false)
    el.addEventListener('did-navigate', moved)
    el.addEventListener('did-navigate-in-page', moved)
    el.addEventListener('page-title-updated', titled)
    el.addEventListener('did-fail-load', failed)
    el.addEventListener('did-start-loading', start)
    el.addEventListener('did-stop-loading', stop)
    box.current?.appendChild(el)
    view.current = el
    setAt(url)
    return () => {
      el.remove()
      if (view.current === el) view.current = null
    }
    // A sign-in or sign-out remounts the page so it loads with the new session.
  }, [url, session])

  const open = () => void window.api.openExternal(at).catch(reportError)
  const copy = () => {
    void navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  const btn = 'shrink-0 rounded p-1 text-muted hover:bg-hover hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent'
  let shown = at
  try {
    const u = new URL(at)
    shown = `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    /* keep it as is */
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-bg" data-testid="artifact-view">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2 text-[12px]">
        <button className={btn} title="Back" disabled={!nav.back} onClick={() => view.current?.goBack()}>
          <IconLeft width={13} height={13} />
        </button>
        <button className={btn} title="Forward" disabled={!nav.forward} onClick={() => view.current?.goForward()}>
          <IconRight width={13} height={13} />
        </button>
        <button className={btn} title="Reload" onClick={() => view.current?.reload()}>
          <IconRefresh width={13} height={13} className={loading ? 'animate-spin' : undefined} />
        </button>
        <IconArtifact width={13} height={13} className="ml-1 shrink-0 text-accent" />
        <span className="min-w-0 truncate font-mono text-[11.5px] text-muted" title={at}>
          {shown}
        </span>
        <div className="flex-1" />
        <button className="shrink-0 rounded px-1.5 py-0.5 text-muted hover:bg-hover hover:text-fg" title="Sign in to claude.ai in Choo Choo, in a window of its own" onClick={() => void window.api.artifactSignIn().catch(reportError)}>
          Sign in…
        </button>
        <button className={btn} title="Copy link" onClick={copy}>
          {copied ? <IconCheck width={13} height={13} /> : <IconCopy width={13} height={13} />}
        </button>
        <button className={btn} title="Open in your browser" onClick={open}>
          <IconGlobe width={13} height={13} />
        </button>
      </div>
      {signIn && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-accent/[0.07] px-3 py-2 text-[12px]" data-testid="artifact-sign-in">
          <span className="min-w-0 flex-1 text-muted">
            Sign in to claude.ai once to see your private and shared artifacts here. You sign in on claude.ai’s own page; Choo Choo never sees your password or sign-in.
          </span>
          <button className="rounded-md bg-fg px-2.5 py-1 font-medium text-bg" onClick={() => void window.api.artifactSignIn(at).catch(reportError)}>
            Sign in
          </button>
          {pasting ? (
            <SignInLinkBox done={() => setPasting(false)} />
          ) : (
            <button className="rounded-md border border-line px-2.5 py-1 text-muted hover:bg-hover hover:text-fg" title="Signing in with email? Paste the link from claude.ai's email here instead of clicking it." onClick={() => setPasting(true)}>
              Paste email link
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 text-[12px] text-del">
          <span className="flex-1">{error}</span>
          <button className="rounded-md border border-line px-2 py-0.5 text-muted hover:bg-hover" onClick={() => view.current?.reload()}>
            Try again
          </button>
        </div>
      )}
      <div ref={box} className="relative min-h-0 flex-1" />
    </div>
  )
}

/** Email sign-in sends a link; pasting it here finishes signing in on Choo Choo's claude.ai session. */
function SignInLinkBox({ done }: { done: () => void }) {
  const [text, setText] = useState('')
  const ok = /^https:\/\/(www\.)?claude\.ai\//i.test(text.trim())
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        void window.api.artifactSignIn(text.trim()).catch(reportError)
        done()
      }}
    >
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="https://claude.ai/magic-link#…" className="w-64 rounded-md border border-line bg-bg px-2 py-1 font-mono text-[11.5px] outline-none" />
      <button disabled={!ok} className="rounded-md border border-line px-2 py-1 text-muted hover:bg-hover disabled:opacity-40">
        Go
      </button>
    </form>
  )
}
