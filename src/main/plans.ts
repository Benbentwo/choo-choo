/**
 * Claude Code's plan files. In plan mode Claude Code has the agent write its plan to a Markdown file
 * under `<config dir>/plans/` and then call ExitPlanMode, which reads the plan back from that file.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** Where Claude Code keeps plan files, unless a `plansDirectory` setting moves them. */
export function plansDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'plans')
}

const inside = (dir: string, p: string) => {
  const rel = relative(dir, p)
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel)
}

/** The real path of `p`, or of its nearest existing parent with the rest appended, so a symlink can't lead out. */
function realish(p: string): string {
  if (existsSync(p)) return realpathSync(p)
  const parent = dirname(p)
  return parent === p ? p : join(realish(parent), p.slice(parent.length))
}

/** Whether `file` is a Markdown file directly or deeper inside the plans folder, after following symlinks. */
export function isPlanFile(file: unknown, dir: string = plansDir()): file is string {
  if (typeof file !== 'string' || !isAbsolute(file) || !file.toLowerCase().endsWith('.md')) return false
  const p = resolve(file)
  if (!inside(resolve(dir), p)) return false
  return inside(realish(resolve(dir)), realish(p))
}

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

/**
 * A PreToolUse hook for chats that must not change files (project threads): file edits are denied
 * unless they go to a plan file, so plan mode still works. A hook rather than `disallowedTools`
 * because it also runs when the chat skips permission prompts, and in subagents.
 */
export function planFilesOnlyHook(dir: string = plansDir()) {
  const check = async (input: { tool_name?: string; tool_input?: unknown }) => {
    if (!EDIT_TOOLS.has(String(input.tool_name))) return {}
    const ti = (input.tool_input ?? {}) as { file_path?: unknown; notebook_path?: unknown }
    const target = input.tool_name === 'NotebookEdit' ? ti.notebook_path : ti.file_path
    let plan = false
    try {
      plan = input.tool_name !== 'NotebookEdit' && isPlanFile(target, dir)
    } catch {
      /* can't tell: deny */
    }
    // Nothing to say for a plan file: Claude Code's own permission rules still apply.
    if (plan) return {}
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision: 'deny' as const,
        permissionDecisionReason: `This chat doesn't edit files. The only files it can write are plan files in ${dir}.`
      }
    }
  }
  // No `onFailure: 'block'`: a Claude Code you installed yourself may be too old for it, and would
  // then refuse to start. The check denies on any error instead of throwing.
  return { PreToolUse: [{ matcher: [...EDIT_TOOLS].join('|'), hooks: [check] }] }
}

/** The plan file a chat is working on: the last plan file a tool call wrote, edited, or ExitPlanMode named. */
export function planFileOf(items: { kind: string; name?: string; input?: unknown; isError?: boolean }[], dir: string = plansDir()): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i]
    // A write that was refused or failed didn't make the file.
    if (x.kind !== 'tool' || x.isError) continue
    const input = (x.input ?? {}) as { file_path?: unknown; planFilePath?: unknown }
    const p = x.name === 'ExitPlanMode' ? input.planFilePath : EDIT_TOOLS.has(String(x.name)) ? input.file_path : undefined
    if (isPlanFile(p, dir)) return p
  }
  return undefined
}

export function readPlanFile(file: string): string | null {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

export function writePlanFile(file: string, text: string, dir: string = plansDir()) {
  if (!isPlanFile(file, dir)) throw new Error('Not a plan file')
  writeFileSync(file, text)
}
