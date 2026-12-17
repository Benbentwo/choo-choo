import { lightsGap } from '../platform'
import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { TitleBarSpacer } from './TitleBarSpacer'
import type { Effort, IntegrationId, ModelId, SourceOption, WorkspaceSource } from '@shared/types'
import { useStore, createWorkspace, reportError, modelLabel, type DraftContext } from '../store'
import { IconBranch, IconDown, IconFolder, IconGithub, IconImage, IconPlus, IconSidebar, IconX } from '../icons'
import { Menu, type MenuItem } from './Menu'
import { RepoIcon } from './Sidebar'
import { MODEL_GROUPS } from '@shared/models'
import { EFFORT_LABEL, EFFORTS } from './Composer'
import { useIntegrations } from './Integrations'
import { MarkdownInput, type MarkdownInputHandle } from './MarkdownInput'
import { inOpenFence } from '../markdown'

const KINDS: { id: WorkspaceSource['kind']; label: string }[] = [
  { id: 'pr', label: 'PRs' },
  { id: 'branch', label: 'Branches' },
  { id: 'issue', label: 'Issues' },
  { id: 'notion', label: 'Notion' },
  { id: 'slack', label: 'Slack' }
]
/** Source tabs that need a sign-in from Settings > Integrations. */
const SIGN_IN: Record<IntegrationId, string> = { linear: 'pick an issue', notion: 'search pages and tasks' }

/** Conductor-style composer for a new workspace: pick the repo, the model, and optionally a PR, branch or issue to start from. */
export function NewWorkspace({ repoId }: { repoId: string }) {
  const { repos, workspaces, defaultModel, defaultEffort, modelDetails, sidebarOpen } = useStore(
    useShallow((s) => ({
      repos: s.repos,
      workspaces: s.workspaces,
      defaultModel: s.settings.defaultModel,
      defaultEffort: s.settings.defaultEffort,
      modelDetails: s.modelDetails,
      sidebarOpen: s.sidebarOpen
    }))
  )
  const repo = repos.find((r) => r.id === repoId)
  const [text, setText] = useState('')
  const [model, setModel] = useState<ModelId>(defaultModel)
  const [effort, setEffort] = useState<Effort>(defaultEffort)
  const [source, setSource] = useState<SourceOption | null>(null)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<'repo' | 'model' | 'source' | 'add' | null>(null)
  const [extra, setExtra] = useState<DraftContext>({ images: [], files: [], folders: [], links: [] })
  const addBtn = useRef<HTMLButtonElement>(null)
  const input = useRef<MarkdownInputHandle>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const addImages = (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type) || f.size > 5 * 1024 * 1024) continue
      const r = new FileReader()
      r.onload = () => setExtra((x) => ({ ...x, images: [...x.images, String(r.result)].slice(0, 10) }))
      r.readAsDataURL(f)
    }
  }
  const repoBtn = useRef<HTMLButtonElement>(null)
  const modelBtn = useRef<HTMLButtonElement>(null)
  const sourceBtn = useRef<HTMLButtonElement>(null)

  const [branches, setBranches] = useState<string[]>([])
  useEffect(() => {
    // Home's Start workspace on a mention hands over its link once; any other repo change starts empty.
    const handed = useStore.getState().draftSource
    setSource(handed)
    if (handed) useStore.getState().set({ draftSource: null })
  }, [repoId])
  useEffect(() => {
    setBranches([])
    let live = true
    window.api.listSources(repoId, 'branch', '').then(
      (opts) => live && setBranches(opts.map((o) => o.title)),
      () => {}
    )
    return () => {
      live = false
    }
  }, [repoId])
  if (!repo) return null

  /** Remembers the base branch per repo, so the next workspace starts from it too. */
  const setBase = async (branch: string) => {
    try {
      await window.api.setRepoBaseBranch(repoId, branch)
      useStore.getState().set({ repos: useStore.getState().repos.map((r) => (r.id === repoId ? { ...r, defaultBranch: branch } : r)) })
    } catch (e) {
      reportError(e)
    }
  }

  const create = async () => {
    if (busy) return
    setBusy(true)
    try {
      await createWorkspace(repoId, { source: source?.source, text, model, effort, extra })
    } catch (e) {
      reportError(e)
      setBusy(false)
    }
  }

  const repoItems: MenuItem[] = repos.filter((r) => !r.hidden).map((r) => ({ label: r.name, checked: r.id === repoId, onClick: () => useStore.getState().set({ draftRepo: r.id }) }))
  const linkable = workspaces.filter((w) => !w.archived && !w.orchestrator)
  const addItems: MenuItem[] = [
    { label: 'Images…', icon: <IconImage />, onClick: () => imageInput.current?.click() },
    { label: 'Files…', icon: <IconFolder />, onClick: () => void window.api.pickFiles().then((f) => f.length && setExtra((x) => ({ ...x, files: [...new Set([...x.files, ...f])] }))) },
    { label: 'Folder…', icon: <IconFolder />, onClick: () => void window.api.pickFolder().then((f) => f && setExtra((x) => ({ ...x, folders: [...new Set([...x.folders, f])] }))) },
    {
      label: 'Link workspace',
      icon: <IconBranch />,
      submenu: linkable.length
        ? linkable.map((w) => ({
            label: w.title,
            hint: repos.find((r) => r.id === w.repoId)?.name,
            checked: extra.links.includes(w.id),
            keepOpen: true,
            onClick: () => setExtra((x) => ({ ...x, links: x.links.includes(w.id) ? x.links.filter((l) => l !== w.id) : [...x.links, w.id] }))
          }))
        : [{ kind: 'label', label: 'No open workspaces' }]
    }
  ]
  const chips = [
    ...extra.links.map((id) => ({ key: `l:${id}`, icon: <IconBranch width={12} height={12} />, label: workspaces.find((w) => w.id === id)?.title ?? id, remove: () => setExtra((x) => ({ ...x, links: x.links.filter((l) => l !== id) })) })),
    ...extra.folders.map((f) => ({ key: `d:${f}`, icon: <IconFolder width={12} height={12} />, label: f.split('/').pop() || f, remove: () => setExtra((x) => ({ ...x, folders: x.folders.filter((y) => y !== f) })) })),
    ...extra.files.map((f) => ({ key: `f:${f}`, icon: null, label: f.split('/').pop() || f, remove: () => setExtra((x) => ({ ...x, files: x.files.filter((y) => y !== f) })) }))
  ]
  const modelItems: MenuItem[] = [
    ...MODEL_GROUPS.flatMap((g, i) => [
      ...(i > 0 ? [{ kind: 'sep' as const }] : []),
      { kind: 'label' as const, label: g.label },
      ...g.models.map((m) => ({ label: modelLabel(m.id, modelDetails), hint: modelDetails[m.id]?.description ?? m.description, checked: m.id === model, keepOpen: true, onClick: () => setModel(m.id) }))
    ]),
    { kind: 'sep' },
    { kind: 'label', label: 'Effort' },
    ...EFFORTS.map((e) => ({ label: EFFORT_LABEL[e], checked: e === effort, keepOpen: true, onClick: () => setEffort(e) }))
  ]
  const currentModel = modelLabel(model, modelDetails)

  return (
    <div className="flex flex-1 flex-col">
      <div className="drag flex h-11 items-center px-3">
        <TitleBarSpacer />
        {!sidebarOpen && (
          <button title="Show sidebar" className={`no-drag ${lightsGap()} rounded p-1 text-muted hover:bg-hover`} onClick={() => useStore.getState().set({ sidebarOpen: true })}>
            <IconSidebar width={16} height={16} />
          </button>
        )}
      </div>
      <div className="mx-auto w-full max-w-2xl px-6 pt-[18vh]">
        <div className="rounded-xl border border-line bg-panel">
          <div className="flex items-center gap-2 px-3 pt-2.5">
            <button ref={repoBtn} className="flex shrink-0 items-center gap-1.5 rounded px-1.5 py-1 font-medium whitespace-nowrap hover:bg-hover" onClick={() => setMenu('repo')}>
              <RepoIcon repo={repo} /> {repo.name} <IconDown className="text-faint" />
            </button>
            {source && (
              <span className="flex min-w-0 items-center gap-1 rounded bg-raised px-2 py-0.5 text-[12px] text-muted">
                <span className="truncate">{source.title}</span>
                <button className="text-faint hover:text-fg" onClick={() => setSource(null)} title="Start from the default branch instead">
                  <IconX width={12} height={12} />
                </button>
              </span>
            )}
            <div className="flex-1" />
            <button ref={sourceBtn} className="flex items-center gap-1 rounded px-1.5 py-1 text-muted hover:bg-hover hover:text-fg" title="Start from a PR, branch, issue, Notion page or Slack thread" onClick={() => setMenu(menu === 'source' ? null : 'source')}>
              <IconGithub /> <IconDown className="text-faint" />
            </button>
          </div>
          <MarkdownInput
            autoFocus
            testId="new-workspace-input"
            className="text-[14px]"
            minLines={4}
            value={text}
            onChange={(t) => setText(t)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                // Inside an open ``` block Enter adds a line; ⌘Enter creates from anywhere.
                if (!e.metaKey && !e.ctrlKey && inOpenFence(text.slice(0, input.current?.caret() ?? text.length))) return false
                e.preventDefault()
                void create()
                return true
              }
              return false
            }}
            onPaste={(e) => {
              const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
              if (!imgs.length) return false
              e.preventDefault()
              addImages(imgs)
              return true
            }}
            ref={input}
            placeholder={source?.source.kind === 'pr' ? 'What should the agent do with this PR? e.g. review it' : 'What do you want to work on?'}
          />
          {(chips.length > 0 || extra.images.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2">
              {extra.images.map((src, i) => (
                <span key={i} className="relative">
                  <img src={src} alt="" className="h-10 w-10 rounded border border-line object-cover" />
                  <button title="Remove image" className="absolute -top-1.5 -right-1.5 rounded-full bg-raised p-0.5 text-faint hover:text-fg" onClick={() => setExtra((x) => ({ ...x, images: x.images.filter((_, j) => j !== i) }))}>
                    <IconX width={10} height={10} />
                  </button>
                </span>
              ))}
              {chips.map((c) => (
                <span key={c.key} className="flex max-w-[220px] items-center gap-1 rounded bg-raised px-2 py-0.5 text-[12px] text-muted">
                  {c.icon}
                  <span className="truncate">{c.label}</span>
                  <button title="Remove" className="text-faint hover:text-fg" onClick={c.remove}>
                    <IconX width={11} height={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2 px-3 pb-2.5">
            <button ref={modelBtn} className="flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-hover" onClick={() => setMenu('model')}>
              <span>{currentModel}</span>
              <span className="text-muted">{EFFORT_LABEL[effort]}</span>
              <IconDown className="text-faint" />
            </button>
            <div className="flex-1" />
            <button ref={addBtn} className="rounded p-1.5 text-muted hover:bg-hover hover:text-fg" title="Add images, files, folders or link a workspace" onClick={() => setMenu('add')}>
              <IconPlus />
            </button>
            <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="hidden" onChange={(e) => e.target.files && addImages(e.target.files)} />
            <button disabled={busy} onClick={() => void create()} className="flex items-center gap-1.5 rounded-md bg-fg px-3 py-1 font-medium text-bg disabled:opacity-50">
              {busy ? 'Creating…' : 'Create'} <span className="text-[11px] opacity-60">↵</span>
            </button>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1.5 px-1 text-[12px] text-faint">
          {source ? (
            `Starts the workspace on ${source.source.kind === 'issue' || source.source.kind === 'notion' || source.source.kind === 'slack' ? 'a new branch for' : ''} ${source.title}.`
          ) : (
            <>
              Starts a new branch from
              <select
                className="rounded-md border border-line bg-bg px-1.5 py-0.5 text-fg outline-none"
                value={repo.defaultBranch}
                onChange={(e) => void setBase(e.target.value)}
                title="Remembered for this repo. PRs from its workspaces target this branch too."
              >
                {[repo.defaultBranch, ...branches.filter((b) => b !== repo.defaultBranch)].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>
      {menu === 'repo' && <Menu anchor={repoBtn.current} align="left" items={repoItems} onClose={() => setMenu(null)} />}
      {menu === 'add' && <Menu anchor={addBtn.current} items={addItems} onClose={() => setMenu(null)} />}
      {menu === 'model' && <Menu anchor={modelBtn.current} align="left" items={modelItems} onClose={() => setMenu(null)} />}
      {menu === 'source' && (
        <SourcePicker
          anchor={sourceBtn.current}
          repoId={repoId}
          onPick={(o) => {
            setSource(o)
            setMenu(null)
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

function SourcePicker({ anchor, repoId, onPick, onClose }: { anchor: HTMLElement | null; repoId: string; onPick: (o: SourceOption) => void; onClose: () => void }) {
  const [kind, setKind] = useState<WorkspaceSource['kind']>('pr')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<SourceOption[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sel, setSel] = useState(0)
  const [signingIn, setSigningIn] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const integrations = useIntegrations()
  const service = kind === 'notion' ? kind : null
  const account = service ? integrations.items?.find((i) => i.id === service) : undefined
  // Signing in is optional: without it, a pasted link still works and the agent reads it with its own MCP tools.
  const signedOut = !!service && !!account && !account.connected

  useEffect(() => {
    let live = true
    setItems(null)
    setErr(null)
    const t = setTimeout(() => {
      window.api.listSources(repoId, kind, q.trim()).then(
        (r) => live && (setItems(r), setSel(0)),
        (e) => live && setErr(String(e?.message ?? e))
      )
    }, 200)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [repoId, kind, q, signedOut])

  const signIn = async () => {
    setSigningIn(true)
    try {
      if (service) await window.api.connectIntegration(service)
    } catch (e) {
      setErr(String((e as Error)?.message ?? e))
    } finally {
      setSigningIn(false)
      integrations.refresh()
    }
  }

  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose()
    window.addEventListener('mousedown', down)
    return () => window.removeEventListener('mousedown', down)
  }, [onClose])

  const r = anchor?.getBoundingClientRect()
  if (!r) return null
  return (
    <div ref={ref} className="fixed z-50 w-[420px] rounded-lg border border-line bg-raised shadow-2xl" style={{ top: r.bottom + 4, left: Math.max(8, r.right - 420) }}>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          else if (e.key === 'ArrowDown') {
            e.preventDefault()
            setSel((i) => Math.min(i + 1, (items?.length ?? 1) - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setSel((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter' && items?.[sel]) onPick(items[sel])
          else if (e.key === 'Tab') {
            e.preventDefault()
            setKind(KINDS[(KINDS.findIndex((k) => k.id === kind) + 1) % KINDS.length].id)
          }
        }}
        placeholder={kind === 'branch' ? 'Search branches' : kind === 'notion' ? 'Search Notion pages and tasks, or paste a link' : kind === 'slack' ? 'Paste a link to a Slack message' : 'Search by title, number, or author'}
        className="w-full border-b border-line bg-transparent px-3 py-2.5 outline-none placeholder:text-faint"
      />
      <div className="flex gap-1 border-b border-line px-2 py-1.5">
        {KINDS.map((k) => (
          <button key={k.id} onClick={() => setKind(k.id)} className={`rounded px-2 py-0.5 text-[12px] ${kind === k.id ? 'bg-hover text-fg' : 'text-muted hover:text-fg'}`}>
            {k.label}
          </button>
        ))}
      </div>
      <div className="max-h-80 overflow-y-auto p-1">
        {err && <div className="px-2 py-3 text-[12px] text-faint">{err.includes('gh') && !service ? 'Could not reach GitHub. Is gh signed in?' : err}</div>}
        {signedOut && account && (
          <div className="flex items-center gap-3 px-2 py-3 text-[12px] text-faint">
            <span className="flex-1">{account.configured ? (signingIn ? 'Finish signing in in your browser…' : `Paste a page link, or sign in to ${account.label} to ${SIGN_IN[account.id]}.`) : 'Paste a page link.'}</span>
            {account.configured && (
              <button disabled={signingIn} className="rounded-md bg-fg px-2.5 py-1 font-medium text-bg disabled:opacity-50" onClick={() => void signIn()}>
                {signingIn ? 'Waiting…' : `Sign in to ${account.label}`}
              </button>
            )}
          </div>
        )}
        {!err && items === null && <div className="px-2 py-3 text-[12px] text-faint">Loading…</div>}
        {items?.length === 0 && <div className="px-2 py-3 text-[12px] text-faint">{kind === 'notion' && !q.trim() ? (signedOut ? 'Paste a Notion page link.' : 'Type to search Notion, or paste a page link.') : kind === 'slack' ? 'Paste a link to any message in the thread (Copy link in Slack). Your agent reads it with its Slack tools.' : 'Nothing found.'}</div>}
        {items?.map((o, i) => (
          <button key={JSON.stringify(o.source)} onMouseEnter={() => setSel(i)} onClick={() => onPick(o)} className={`flex w-full items-center gap-3 rounded px-2 py-1.5 text-left ${i === sel ? 'bg-hover' : ''}`}>
            <div className="min-w-0 flex-1">
              <div className="truncate">{o.title}</div>
              {o.detail && <div className="truncate text-[11px] text-faint">{o.detail}</div>}
            </div>
            {i === sel && <span className="shrink-0 text-[11px] text-faint">Select ↵</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
