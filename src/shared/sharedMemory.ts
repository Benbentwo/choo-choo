import { memoryTurnPrefix } from './usageSavings'

/**
 * Shared memory (experimental, docs/prd/shared-memory.md): every workspace chat, whatever the model
 * (Claude, Codex, Gemini), starts with its project's memory file and may add to it. It is the same file
 * the orchestrator has always kept (~/choo-choo/memory), so what Claude saved there carries over.
 */

/** Whether a turn in this chat gets the memory block. Orchestrator chats already get memory their own way. */
export function usesSharedMemory(settings: { experimentalSharedMemory?: boolean }, ws: { orchestrator?: boolean }): boolean {
  return settings.experimentalSharedMemory === true && !ws.orchestrator
}

/** How an agent of any provider saves to memory: by editing the file with its own tools. */
export function sharedMemoryHowToSave(path: string): string {
  return [
    `This memory is shared by every agent in this project, on any model. To save something later agents should know`,
    `(a decision, a convention, a preference the person stated, a gotcha you hit), edit ${path} with your file tools:`,
    'add or correct a short bullet under the right heading, remove what is no longer true, keep the file under ~150 lines,',
    'and never save secrets. Read the file again just before you edit it: other agents write to it too.'
  ].join(' ')
}

/**
 * The block to put before this turn's message, or nothing when the session already has this version of
 * the memory. A new session always gets it.
 */
export function sharedMemoryPrefix(o: { memory: string; path: string; lastHash?: string; newSession: boolean }): { prefix?: string; hash: string } {
  const turn = memoryTurnPrefix(o)
  if (!turn.prefix) return turn
  return { hash: turn.hash, prefix: `${turn.prefix}\n${sharedMemoryHowToSave(o.path)}` }
}

/** Whether a chat's session already holds earlier turns, so an unchanged memory needn't be sent again. */
export function hasLiveSession(o: { claude: boolean; resume?: string; forkAt?: string | null; cliSessionId?: string }): boolean {
  if (o.forkAt !== undefined) return false
  return o.claude ? !!o.resume : !!o.cliSessionId
}
