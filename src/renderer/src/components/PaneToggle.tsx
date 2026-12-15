import type { ReactNode } from 'react'
import type { Workspace } from '@shared/types'
import { useStore, isRightOpen, setRightOpen } from '../store'
import { IconX } from '../icons'
import { keyLabel } from '../keys'

/**
 * The title bar's pane toggles all look alike: a named, outlined text button, filled while its
 * pane is open (Threads, Analytics, Details). Each pane it opens has an x in its header that closes it.
 */
export function PaneToggle({ open, onToggle, title, children, testId }: { open: boolean; onToggle: () => void; title: string; children: ReactNode; testId?: string }) {
  return (
    <button
      data-testid={testId}
      aria-pressed={open}
      className={`no-drag flex shrink-0 items-center gap-1.5 rounded-md border border-line px-2 py-0.5 text-[12px] ${open ? 'bg-raised text-fg' : 'text-muted hover:bg-hover hover:text-fg'}`}
      onClick={onToggle}
      title={title}
    >
      {children}
    </button>
  )
}

/** The x in a side pane's header. */
export function PaneClose({ onClose, title, testId }: { onClose: () => void; title: string; testId?: string }) {
  return (
    <button data-testid={testId} className="no-drag shrink-0 rounded p-1 text-faint hover:bg-hover hover:text-fg" onClick={onClose} title={title}>
      <IconX width={12} height={12} />
    </button>
  )
}

/** What the right panel is called: an orchestrator's holds only its usage graphs, a workspace's holds its changes, checks and review. */
export const rightPaneName = (ws: Workspace | null | undefined): string => (ws?.orchestrator ? 'Analytics' : 'Details')

/** Hides the right panel beside `ws` (by default the one on screen). */
export function closeRightPane(ws?: Workspace | null): void {
  setRightOpen(false, ws ?? undefined)
}

/** Shows or hides the right panel (⌘⌥B). Analytics and Details each keep their own open state. */
export function RightPaneToggle({ ws }: { ws: Workspace | null | undefined }) {
  const open = useStore((s) => isRightOpen(s, ws))
  const name = rightPaneName(ws)
  return (
    <PaneToggle
      testId="toggle-right"
      open={open}
      onToggle={() => setRightOpen(!open, ws)}
      title={keyLabel(`${open ? 'Hide' : 'Show'} ${name.toLowerCase()} (⌘⌥B)`)}
    >
      {name}
    </PaneToggle>
  )
}

/** True while a workspace's terminal is on screen: the Details pane is open and its terminal isn't folded. */
export const terminalShown = (st: { rightOpen: boolean; bottomOpen: boolean }): boolean => st.rightOpen && st.bottomOpen

/**
 * Shows or hides the workspace terminal (⌘J). It lives at the bottom of the Details pane, so showing it
 * opens that pane too; hiding it only folds the terminal and leaves Details as it was.
 */
export function toggleTerminal(): void {
  const st = useStore.getState()
  if (terminalShown(st)) st.set({ bottomOpen: false })
  else st.set({ bottomOpen: true, rightOpen: true })
}

/** The title bar's Terminal button, beside Details in a workspace. */
export function TerminalPaneToggle() {
  const open = useStore(terminalShown)
  return (
    <PaneToggle testId="toggle-terminal" open={open} onToggle={toggleTerminal} title={keyLabel(`${open ? 'Hide' : 'Show'} terminal (⌘J)`)}>
      Terminal
    </PaneToggle>
  )
}
