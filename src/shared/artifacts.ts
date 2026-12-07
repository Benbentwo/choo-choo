/**
 * Claude artifacts shown live inside Choo Choo (docs/prd/artifacts.md, decision 0029). Pure helpers
 * shared by the main process, the renderer and the tests: which links are artifacts, and where the
 * artifact pane may go.
 */

/**
 * The web session artifact panes use. Persisted, so a claude.ai sign-in survives restarts, and kept
 * apart from the app's own session: the app window never sees claude.ai's cookies, and claude.ai never
 * sees the app's.
 */
export const ARTIFACT_PARTITION = 'persist:claude-artifacts'

export interface ArtifactLink {
  /** The link to open, as written (https only). */
  url: string
  /** The artifact's id from the path, for labels and matching. */
  id: string
}

const ID = '([A-Za-z0-9_-]{6,64})'
const PATHS: RegExp[] = [
  // Shared and private artifacts: claude.ai/artifact/<id>
  new RegExp(`^/artifact/${ID}/?$`),
  // Published to the web: claude.ai/public/artifacts/<id>, claude.site/artifacts/<id>
  new RegExp(`^/public/artifacts/${ID}/?$`),
  new RegExp(`^/artifacts/${ID}/?$`),
  // Shared from Claude Code: claude.ai/code/artifact/<id>
  new RegExp(`^/code/artifact/${ID}/?$`)
]

/** The artifact a link points at, or null when it isn't a claude.ai artifact link. */
export function parseArtifactLink(href: string | null | undefined): ArtifactLink | null {
  if (!href) return null
  let u: URL
  try {
    u = new URL(href.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  if (host !== 'claude.ai' && host !== 'www.claude.ai' && host !== 'claude.site') return null
  // Shared from Cowork: claude.ai/cowork-artifact?shared=<id>
  if (u.pathname === '/cowork-artifact') {
    const id = u.searchParams.get('shared')
    return id && new RegExp(`^${ID}$`).test(id) ? { url: u.toString(), id } : null
  }
  for (const re of PATHS) {
    const m = re.exec(u.pathname)
    if (m) return { url: u.toString(), id: m[1] }
  }
  return null
}

/** Hosts the artifact pane itself may show. Artifact frames inside claude.ai come from claudeusercontent.com. */
export function isArtifactHost(host: string): boolean {
  const h = host.toLowerCase()
  return h === 'claude.ai' || h.endsWith('.claude.ai') || h === 'claude.site' || h.endsWith('.claude.site') || h === 'claudeusercontent.com' || h.endsWith('.claudeusercontent.com')
}

/** Whether the artifact pane may load this page in its main frame. Anything else opens in the browser or the sign-in window. */
export function canShowInPane(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && isArtifactHost(u.hostname)
  } catch {
    return false
  }
}

/** claude.ai's own sign-in pages. A pane on one of these sends sign-in steps on other sites to the sign-in window. */
export function isSignInPage(url: string): boolean {
  try {
    const u = new URL(url)
    if (!isArtifactHost(u.hostname)) return false
    return /^\/(login|logout|signup|magic-link|sso|oauth|auth)(\/|$)/.test(u.pathname)
  } catch {
    return false
  }
}

/**
 * The sign-in window has finished: it's back on claude.ai, off the sign-in pages. Sign-in may pass
 * through Google, Apple or a company's single sign-on first, so the window allows any https page.
 */
export function signInDone(url: string): boolean {
  return canShowInPane(url) && !isSignInPage(url) && new URL(url).hostname.toLowerCase().endsWith('claude.ai')
}

/**
 * Electron's default user agent names Electron and the app, and some sign-in providers refuse such
 * browsers. The pane is Chromium, so it says so and nothing more.
 */
export function plainUserAgent(ua: string): string {
  return ua
    .replace(/\s(Electron|choo-choo|Choo ?Choo)\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** A label for a link, tab or pane until the page names itself. */
export function artifactLabel(_url: string): string {
  return 'Claude artifact'
}

/** Page titles end with " - Claude" or " | Claude"; tabs don't need it. */
export function cleanArtifactTitle(title: string): string {
  return title.replace(/\s*[|\-–—]\s*Claude\s*$/i, '').trim()
}
