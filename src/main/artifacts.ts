import { app, BrowserWindow, session, shell, type Session, type WebContents } from 'electron'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { ARTIFACT_PARTITION, canShowInPane, isSignInPage, parseArtifactLink, plainUserAgent, signInDone } from '@shared/artifacts'

/**
 * Live Claude artifacts (docs/prd/artifacts.md, decision 0029). Artifact panes are `<webview>`s on
 * claude.ai in their own persisted session, so the person signs in to claude.ai once, on claude.ai's
 * own page, and private and shared artifacts work like they do in a browser.
 *
 * What keeps it a plain browser pane:
 * - Every webview is checked as it attaches: only this session, only a claude.ai artifact page, no
 *   preload, no Node, sandboxed, context isolated.
 * - The pane's main frame stays on claude.ai and its artifact domains. Other links open in the
 *   default browser; sign-in steps on other sites (Google, Apple, a company's single sign-on) go to a
 *   separate sign-in window on the same session.
 * - No script is injected, and the app never reads the session's cookies or storage. Sign out
 *   clears it.
 * - Pages may only write to the clipboard and go full screen; every other permission is refused.
 */

export interface ArtifactDeps {
  /** Sends to the app window. */
  send: (channel: string, ...args: unknown[]) => void
  /** The app window, to put the sign-in window over. */
  window: () => BrowserWindow | null
}

const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])

let ses: Session | null = null
let signInWin: BrowserWindow | null = null
let signingIn: Promise<boolean> | null = null
let deps: ArtifactDeps | null = null

/** Artifact panes and the sign-in window: the app's usual link handling leaves these alone. */
export function isArtifactContents(contents: WebContents): boolean {
  return !!ses && contents.session === ses
}

export function artifactSession(): Session {
  if (!ses) ses = session.fromPartition(ARTIFACT_PARTITION)
  return ses
}

export function setupArtifacts(d: ArtifactDeps) {
  deps = d
  const s = artifactSession()
  s.setUserAgent(plainUserAgent(s.getUserAgent()))
  s.setPermissionRequestHandler((_wc, permission, cb) => cb(ALLOWED_PERMISSIONS.has(permission)))
  s.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission))
  const demo = app.isPackaged ? undefined : process.env.CHOO_DEMO_ARTIFACTS
  if (demo) serveDemo(s, demo)

  app.on('web-contents-created', (_e, contents) => {
    // Any window that hosts webviews: only artifact panes may attach, locked down.
    if (contents.getType() === 'window') contents.on('will-attach-webview', (e, prefs, params) => {
      if (params.partition !== ARTIFACT_PARTITION || !canShowInPane(params.src)) return e.preventDefault()
      delete prefs.preload
      prefs.nodeIntegration = false
      prefs.nodeIntegrationInSubFrames = false
      prefs.contextIsolation = true
      prefs.sandbox = true
      prefs.webSecurity = true
      prefs.allowRunningInsecureContent = false
    })
    if (!isArtifactContents(contents)) return
    if (contents.getType() === 'webview') guardPane(contents)
  })
}

/** The pane's rules: claude.ai only; other links go to the browser, sign-in steps to the sign-in window. */
function guardPane(contents: WebContents) {
  const offsite = (url: string) => {
    if (isSignInPage(contents.getURL())) return void openSignIn(url)
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  }
  const guard = (e: { preventDefault: () => void }, url: string, isMainFrame = true) => {
    if (!isMainFrame || canShowInPane(url)) return
    e.preventDefault()
    offsite(url)
  }
  contents.on('will-navigate', (e, url) => guard(e, url))
  contents.on('will-redirect', (e, url, _inPlace, isMainFrame) => guard(e, url, isMainFrame))
  contents.setWindowOpenHandler(({ url }) => {
    const artifact = parseArtifactLink(url)
    if (artifact) deps?.send('artifact:open', artifact.url)
    else if (canShowInPane(url) && isSignInPage(url)) openSignIn(url)
    else offsite(url)
    return { action: 'deny' }
  })
}

/**
 * claude.ai's sign-in page in a window of its own, on the artifact session. It may visit any https
 * page, because sign-in can pass through Google, Apple or a company's single sign-on. It closes once
 * it's back on claude.ai past the sign-in pages, and the panes reload signed in.
 */
export function openSignIn(url = 'https://claude.ai/login'): Promise<boolean> {
  if (!/^https:\/\//i.test(url)) url = 'https://claude.ai/login'
  if (signInWin && !signInWin.isDestroyed() && signingIn) {
    void signInWin.loadURL(url)
    signInWin.focus()
    return signingIn
  }
  const parent = deps?.window() ?? undefined
  const win = new BrowserWindow({
    width: 520,
    height: 760,
    parent,
    title: 'Sign in to Claude',
    autoHideMenuBar: true,
    webPreferences: { partition: ARTIFACT_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false }
  })
  signInWin = win
  let done = false
  const finish = (url: string) => {
    if (done || !signInDone(url)) return
    done = true
    deps?.send('artifact:signed-in')
    if (!win.isDestroyed()) win.close()
  }
  const contents = win.webContents
  const httpsOnly = (e: { preventDefault: () => void }, url: string, isMainFrame = true) => {
    if (isMainFrame && !/^https:\/\//i.test(url)) e.preventDefault()
  }
  contents.on('will-navigate', (e, u) => httpsOnly(e, u))
  contents.on('will-redirect', (e, u, _p, isMainFrame) => httpsOnly(e, u, isMainFrame))
  contents.on('did-navigate', (_e, u) => finish(u))
  contents.on('did-navigate-in-page', (_e, u, isMainFrame) => isMainFrame && finish(u))
  // Sign-in popups load here instead: one window for the whole flow.
  contents.setWindowOpenHandler(({ url: u }) => {
    if (/^https:\/\//i.test(u)) void contents.loadURL(u)
    return { action: 'deny' }
  })
  void win.loadURL(url)
  signingIn = new Promise((resolve) =>
    win.once('closed', () => {
      if (signInWin === win) (signInWin = null), (signingIn = null)
      resolve(done)
    })
  )
  return signingIn
}

/** Forgets the claude.ai sign-in and everything claude.ai stored in Choo Choo. */
export async function signOut() {
  const s = artifactSession()
  await s.clearStorageData()
  await s.clearCache()
  deps?.send('artifact:signed-in')
}

/**
 * Recordings and tests (source builds only): claude.ai artifact links answer from files in a folder,
 * `<dir>/<id>.html`, so a demo can show a made-up artifact without signing in or going online.
 */
function serveDemo(s: Session, dir: string) {
  s.protocol.handle('https', async (req) => {
    const a = parseArtifactLink(req.url)
    if (a) {
      try {
        return new Response(await readFile(join(dir, `${a.id}.html`)), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      } catch {
        /* falls through to not found */
      }
    }
    return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } })
  })
}
