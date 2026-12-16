import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { parseGithubLink } from '@shared/githubLink'
import { inboxPr, type InboxPr } from '@shared/prInbox'
import { addPrToProject, refreshPrInbox, useStore } from '../store'
import { IconPR } from '../icons'

/**
 * "Add a pull request" (right-click a project or a project thread): paste any PR link, or pick one of
 * yours or one waiting on your review from the PRs page. The PR's workspace (reused, or cloned and
 * opened) moves under the project, or under the thread, which then owns it. See docs/prd/projects.md.
 */

/** Opens the dialog for a project, or for one of its threads. */
export function askToAddPr(groupId: string, threadId?: string) {
  useStore.getState().set({ addPrTarget: { groupId, threadId } })
}

export function AddPrDialog() {
  const s = useStore(
    useShallow((st) => ({
      addPrTarget: st.addPrTarget,
      groups: st.groups,
      chats: st.chats,
      workspaces: st.workspaces,
      repos: st.repos,
      prInbox: st.prInbox,
      prInboxLoading: st.prInboxLoading
    }))
  )
  const t = s.addPrTarget
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!t) return
    setText('')
    setError('')
    setBusy(null)
    if (!useStore.getState().prInbox) void refreshPrInbox()
  }, [t?.groupId, t?.threadId])
  if (!t) return null
  const group = s.groups.find((g) => g.id === t.groupId)
  const thread = t.threadId ? s.chats.find((c) => c.id === t.threadId) : undefined
  const close = () => useStore.getState().set({ addPrTarget: null })
  const add = async (key: string, get: () => Promise<InboxPr>) => {
    if (busy) return
    setBusy(key)
    setError('')
    try {
      await addPrToProject(await get(), t.groupId, t.threadId)
      close()
    } catch (e) {
      setError(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      setBusy(null)
    }
  }
  const q = text.trim()
  const link = parseGithubLink(/^https?:\/\//i.test(q) ? q : `https://${q}`)
  const looksLikeUrl = /^(https?:\/\/)?(www\.)?github\.com\//i.test(q) || /^https?:\/\//i.test(q)
  const addLink = () => {
    if (!link || link.kind !== 'pr') return setError('Paste a link to a GitHub pull request, like https://github.com/owner/repo/pull/12.')
    void add('link', async () => {
      const r = await window.api.linkPreview(link.url)
      if (r.preview.kind !== 'pr') throw new Error('That link is not a pull request.')
      return inboxPr(r.preview, r)
    })
  }
  // The project's own repos first, then the rest; workspaces already in this spot are left out.
  const here = new Set(s.workspaces.filter((w) => !w.archived && w.orchestratorId === t.groupId && (w.threadId ?? undefined) === t.threadId).map((w) => w.id))
  const repoNames = new Set(s.repos.filter((r) => group?.repoIds.includes(r.id)).map((r) => r.name.toLowerCase()))
  const inProject = (p: InboxPr) => repoNames.has(p.repo.split('/')[1]?.toLowerCase() ?? '')
  const needle = looksLikeUrl ? '' : q.toLowerCase()
  const prs = (s.prInbox?.prs ?? [])
    .filter((p) => !(p.workspaceId && here.has(p.workspaceId)))
    .filter((p) => !needle || `${p.repo}#${p.number} ${p.title} ${p.author}`.toLowerCase().includes(needle))
    .sort((a, b) => Number(inProject(b)) - Number(inProject(a)) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 50)
  return createPortal(
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="flex max-h-[70vh] w-[520px] flex-col rounded-xl border border-line bg-panel p-4 shadow-2xl" data-testid="add-pr-dialog">
        <div className="mb-0.5 flex items-center gap-2 font-semibold">
          <IconPR width={15} height={15} /> Add a pull request
        </div>
        <div className="mb-3 text-[12px] text-muted">
          To <span className="text-fg">{group?.name ?? 'project'}</span>
          {thread ? <span className="text-fg"> › # {thread.title}</span> : ' (under Pull requests)'}
          {thread ? '. The thread owns it and gets its updates.' : '.'}
        </div>
        <input
          autoFocus
          className="w-full rounded-md border border-line bg-bg px-2.5 py-1.5 text-[12.5px] outline-none focus:border-accent"
          placeholder="Paste a PR link, or filter your PRs below"
          aria-label="PR link or filter"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              close()
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              if (looksLikeUrl) addLink()
              else if (prs[0]) void add(`${prs[0].repo}#${prs[0].number}`, async () => prs[0])
            }
          }}
        />
        {error && <div className="mt-1.5 text-[11.5px] text-del">{error}</div>}
        {looksLikeUrl ? (
          <button className="mt-3 self-end rounded-md bg-fg px-3 py-1 text-[12px] font-semibold text-bg disabled:opacity-40" disabled={!!busy} onClick={addLink}>
            {busy === 'link' ? 'Adding…' : 'Add'}
          </button>
        ) : (
          <>
            <div className="mt-3 mb-1 text-[11px] text-faint">Yours and waiting on your review{s.prInboxLoading ? ' (loading…)' : ''}</div>
            <div className="-mx-1 min-h-0 flex-1 overflow-y-auto">
              {prs.map((p) => {
                const key = `${p.repo}#${p.number}`
                return (
                  <button
                    key={key}
                    disabled={!!busy}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover disabled:opacity-60"
                    title={p.workspaceId ? 'Already open in a workspace: it moves here' : 'Opens a workspace on this PR here'}
                    onClick={() => void add(key, async () => p)}
                  >
                    <span className="shrink-0 font-mono text-[11.5px] text-sky-400">#{p.number}</span>
                    <span className="flex-1 truncate">{p.title}</span>
                    <span className="shrink-0 font-mono text-[11px] text-faint">{busy === key ? 'Adding…' : p.repo.split('/')[1]}</span>
                  </button>
                )
              })}
              {prs.length === 0 && <div className="px-2 py-2 text-[12px] text-faint">{s.prInboxLoading ? 'Loading your PRs…' : needle ? 'No PR matches. Paste its link instead.' : 'No open PRs of yours or waiting on you. Paste a link instead.'}</div>}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}
