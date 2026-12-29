/**
 * Read-only status of a project's repos and folders for orchestrator chats (repo_status): branch,
 * ahead/behind, whether the remote has newer commits, uncommitted changes and submodules. It may
 * fetch remote-tracking refs with the person's own git sign-in (any host, Azure DevOps included),
 * and never touches the working tree, the index or local branches.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'

export interface RepoStatus {
  name: string
  path: string
  git: boolean
  branch?: string
  head?: string
  upstream?: string
  ahead?: number
  behind?: number
  /** False when the fetch failed (no network, no sign-in): ahead/behind are as of the last fetch. */
  fetched?: boolean
  fetchError?: string
  changes?: number
  changed?: string[]
  submodules?: { path: string; state: 'ok' | 'not checked out' | 'different commit' | 'conflict'; commit: string }[]
  error?: string
}

type Run = (args: string[], cwd: string, timeoutMs: number) => Promise<string>

const runGit: Run = (args, cwd, timeoutMs) =>
  new Promise((resolve, reject) =>
    execFile(
      'git',
      args,
      // No credential prompt can hang a chat: a fetch that needs one fails and says so.
      { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true },
      (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim().split('\n').slice(-1)[0])) : resolve(stdout))
    )
  )

const SUB_STATE: Record<string, NonNullable<RepoStatus['submodules']>[number]['state']> = { ' ': 'ok', '-': 'not checked out', '+': 'different commit', U: 'conflict' }

export async function repoStatus(path: string, name = basename(path), o: { fetch?: boolean; run?: Run } = {}): Promise<RepoStatus> {
  const run = o.run ?? runGit
  if (!existsSync(join(path, '.git'))) return { name, path, git: false }
  const s: RepoStatus = { name, path, git: true }
  try {
    s.branch = (await run(['rev-parse', '--abbrev-ref', 'HEAD'], path, 10_000)).trim()
    s.head = (await run(['log', '-1', '--format=%h %cs %s'], path, 10_000)).trim()
    s.upstream = (await run(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], path, 10_000).catch(() => '')).trim() || undefined
    if (o.fetch !== false && s.upstream) {
      const remote = s.upstream.split('/')[0]
      // Updates remote-tracking refs only; --no-write-fetch-head leaves FETCH_HEAD alone.
      await run(['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', remote], path, 60_000).then(
        () => (s.fetched = true),
        (e: Error) => ((s.fetched = false), (s.fetchError = e.message))
      )
    }
    if (s.upstream) {
      const [ahead, behind] = (await run(['rev-list', '--left-right', '--count', `HEAD...${s.upstream}`], path, 20_000)).trim().split(/\s+/).map(Number)
      Object.assign(s, { ahead, behind })
    }
    const status = (await run(['status', '--porcelain', '--ignore-submodules=dirty'], path, 30_000)).split('\n').filter(Boolean)
    s.changes = status.length
    if (status.length) s.changed = status.slice(0, 15)
    if (existsSync(join(path, '.gitmodules'))) {
      s.submodules = (await run(['submodule', 'status'], path, 30_000).catch(() => ''))
        .split('\n')
        .filter(Boolean)
        .map((l) => ({ state: SUB_STATE[l[0]] ?? 'ok', commit: l.slice(1, 9), path: l.slice(1).trim().split(/\s+/)[1] ?? '' }))
    }
  } catch (e) {
    s.error = (e as Error).message
  }
  return s
}

/** Every repo, every project folder (marked when it isn't a git repo) and the git repos inside folders. */
export function statusTargets(repos: { name: string; path: string }[], folders: string[], reposIn: (folder: string) => string[]): { name: string; path: string }[] {
  const out = new Map<string, string>()
  for (const r of repos) out.set(r.path, r.name)
  for (const f of folders) {
    if (!out.has(f)) out.set(f, basename(f))
    for (const rel of reposIn(f)) if (rel !== '.') out.set(join(f, rel), `${basename(f)}/${rel}`)
  }
  return [...out].map(([path, name]) => ({ name, path }))
}
