/**
 * Gemini CLI reads GEMINI.md and Codex CLI reads AGENTS.md, so a repo set up for Claude Code (a
 * CLAUDE.md at its top, or in .claude/) would give a Gemini or Codex workspace none of its rules.
 * The first turn of such a chat carries them instead. See docs/prd/gemini-orchestrator.md.
 */
export const INSTRUCTION_FILES = ['CLAUDE.md', '.claude/CLAUDE.md'] as const
const LIMIT = 24_000

/** The prefix for a non-Claude chat's first turn in `cwd`, or '' when the repo has no CLAUDE.md. */
export function claudeInstructions(cwd: string, read: (path: string) => string | null): string {
  const parts: string[] = []
  let left = LIMIT
  for (const name of INSTRUCTION_FILES) {
    const body = read(`${cwd.replace(/[\\/]+$/, '')}/${name}`)?.trim()
    if (!body || left <= 0) continue
    const cut = body.length > left ? `${body.slice(0, left)}\n[cut: the rest of ${name} is longer than Choo Choo passes on]` : body
    left -= cut.length
    parts.push(`<project-instructions file="${name}">\n${cut}\n</project-instructions>`)
  }
  if (!parts.length) return ''
  return `This repository's instructions for coding agents, written for Claude Code. Follow them as you would your own instructions file.\n\n${parts.join('\n\n')}`
}
