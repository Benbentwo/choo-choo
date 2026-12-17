import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { TitleBarSpacer } from './TitleBarSpacer'
import { useStore, addRepository, openOrchestrator } from '../store'
import { IconAddon, IconEye, IconFolder, IconFolderPlus, IconGear, IconGlobe, IconOrchestrator, IconSidebar, IconTool } from '../icons'
import { BrandMark } from './BrandMark'
import { ContinueCard } from './ContinueWork'
import { RecentWork } from './RecentWork'
import { isMac, lightsGap } from '../platform'

const TOOLS: Record<string, { name: string; install: string }> = {
  git: { name: 'Git for Windows (git and Git Bash)', install: 'winget install Git.Git' },
  gh: { name: 'GitHub CLI (gh)', install: 'winget install GitHub.cli' }
}

/** Windows only: names the tools agents and scripts need that aren't installed. Dismissible. */
function MissingToolsCard() {
  const [missing, setMissing] = useState<string[]>([])
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('home-missing-tools-hidden') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    if (hidden || isMac() || !window.api.missingTools) return
    void window.api
      .missingTools()
      .then(setMissing)
      .catch(() => setMissing([]))
  }, [hidden])
  const tools = missing.map((m) => TOOLS[m]).filter(Boolean)
  if (hidden || !tools.length) return null
  return (
    <div className="mb-6 rounded-lg border border-line bg-panel px-4 py-3 text-[13px]">
      <div className="mb-1 flex items-center">
        <span className="flex-1 font-medium">Missing: {tools.map((t) => t.name).join(' and ')}</span>
        <button
          className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg"
          onClick={() => {
            setHidden(true)
            try {
              localStorage.setItem('home-missing-tools-hidden', '1')
            } catch {
              /* storage unavailable */
            }
          }}
        >
          Dismiss
        </button>
      </div>
      <p className="mb-2 text-muted">Claude Code needs Git Bash on Windows, and pull requests need the GitHub CLI. Install them in a terminal, then restart Choo Choo:</p>
      {tools.map((t) => (
        <code key={t.install} className="selectable block font-mono text-[12px] text-fg">
          {t.install}
        </code>
      ))}
    </div>
  )
}

export function Home() {
  const { firstRepoId, sidebarOpen } = useStore(
    useShallow((s) => ({
      firstRepoId: s.repos.find((r) => !r.hidden)?.id,
      sidebarOpen: s.sidebarOpen
    }))
  )
  const [hideExplore, setHideExplore] = useState(() => {
    try {
      return localStorage.getItem('home-explore-hidden') === '1'
    } catch {
      return false
    }
  })
  const settings = (tab: 'agents' | 'plugins' | 'addons' | 'mcp' | 'integrations' | 'appearance') => () => useStore.getState().set({ modal: 'settings', settingsTab: tab })
  const explore: { title: string; body: string; icon: React.ReactNode; run: () => void }[] = [
    { title: 'Helper agents', body: 'Scout, reviewer, security reviewer and an advisor that checks each turn (from oh-my-pi).', icon: <IconEye width={16} height={16} />, run: settings('agents') },
    {
      title: 'Orchestrator',
      body: 'Say what you want and it starts and steers workspaces for you.',
      icon: <IconOrchestrator width={16} height={16} />,
      run: firstRepoId ? () => void openOrchestrator(firstRepoId) : () => useStore.getState().set({ modal: 'create' })
    },
    { title: 'Plugins and skills', body: 'Install Claude Code plugins and turn skills on or off.', icon: <IconTool width={16} height={16} />, run: settings('plugins') },
    { title: 'Add-ons', body: 'Add views and tools to Choo Choo, from public sources or your team\'s private repo.', icon: <IconAddon width={16} height={16} />, run: settings('addons') },
    { title: 'MCP servers', body: 'See and manage the tools your agents can reach, per project.', icon: <IconGear width={16} height={16} />, run: settings('mcp') },
    { title: 'Integrations', body: 'Connect Linear and Notion so agents can use them.', icon: <IconGlobe width={16} height={16} />, run: settings('integrations') },
    { title: 'Themes', body: 'Colors, accent, font size and density.', icon: <IconEye width={16} height={16} />, run: settings('appearance') },
    // Conductor is Mac only, so its import is too.
    ...(isMac()
      ? [{ title: 'Import from Conductor', body: 'Bring over projects, workspaces and chats.', icon: <IconFolder width={16} height={16} />, run: () => useStore.getState().set({ modal: 'conductor' }) }]
      : [])
  ]
  const actions = [
    { label: 'Open project', icon: <IconFolder width={18} height={18} />, run: () => void addRepository() },
    { label: 'Open GitHub project', icon: <IconGlobe width={18} height={18} />, run: () => useStore.getState().set({ modal: 'create' }) },
    { label: 'Quick start', icon: <IconFolderPlus width={18} height={18} />, run: () => useStore.getState().set({ modal: 'quickstart' }) }
  ]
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
      <div className="mx-auto w-full max-w-2xl flex-1 px-6 pt-24">
        <h1 className="mb-2 flex items-center gap-3 text-[28px] font-[750] tracking-[-0.025em]">
          <BrandMark size={64} />
          Choo Choo
        </h1>
        <p className="mb-8 text-muted">Run Claude Code agents in parallel, each in its own git worktree.</p>
        <RecentWork />
        <ContinueCard />
        <MissingToolsCard />
        <div className="grid grid-cols-3 gap-3">
          {actions.map((a) => (
            <button key={a.label} onClick={a.run} className="flex flex-col items-start gap-3 rounded-lg border border-line px-4 py-3 text-left whitespace-nowrap hover:bg-hover">
              <span className="text-muted">{a.icon}</span>
              {a.label}
            </button>
          ))}
        </div>
        <button onClick={() => useStore.getState().set({ modal: 'open-share' })} className="mt-4 text-[12px] text-muted hover:text-fg">
          Open a shared session…
        </button>
        {!hideExplore && (
          <div className="mt-10">
            <div className="mb-2 flex items-center text-[12px] font-medium text-faint">
              <span className="flex-1">Explore</span>
              <button
                className="rounded-md border border-line px-2 py-0.5 font-normal text-muted hover:bg-hover hover:text-fg"
                title="Hide Explore. A Show Explore link brings it back."
                onClick={() => {
                  setHideExplore(true)
                  try {
                    localStorage.setItem('home-explore-hidden', '1')
                  } catch {
                    /* storage unavailable */
                  }
                }}
              >
                Hide
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {explore.map((e) => (
                <button key={e.title} onClick={e.run} className="flex items-start gap-3 rounded-lg border border-line px-3 py-2.5 text-left hover:bg-hover">
                  <span className="mt-0.5 text-muted">{e.icon}</span>
                  <span className="min-w-0">
                    <span className="block">{e.title}</span>
                    <span className="block text-[12px] text-faint">{e.body}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {hideExplore && (
          <button
            className="mt-10 text-[12px] text-faint hover:text-fg"
            onClick={() => {
              setHideExplore(false)
              try {
                localStorage.removeItem('home-explore-hidden')
              } catch {
                /* storage unavailable */
              }
            }}
          >
            Show Explore
          </button>
        )}
      </div>
    </div>
  )
}
