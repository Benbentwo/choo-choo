import type { ChatItem } from '@shared/types'
import { parseAutoUpdate, stripAddon, stripRouted } from '@shared/projects'
import { stripRunMarker } from '@shared/automations'

/**
 * Prompts sent by a button, shown as that button's name instead of the full text. Each pattern
 * matches the first line of the prompt builder named beside it; keep them in step.
 */
const BUTTON_PROMPTS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Create a (draft )?pull request for the work on this branch \(/, (m) => (m[1] ? 'Create draft PR' : 'Create PR')], // prPrompt
  [/^Review the changes on this branch compared to `/, () => 'Review code'], // REVIEW_PROMPT
  [/^Do a security review of the changes on this branch compared to `/, () => 'Security review'], // SECURITY_REVIEW_PROMPT
  [/^These checks are failing on PR #(\d+):/, (m) => `Fix checks on #${m[1]}`], // fixChecksPrompt
  [/^PR #(\d+) has merge conflicts with /, (m) => `Resolve conflicts on #${m[1]}`], // resolveConflictsPrompt
  [/^Address the review feedback on PR #(\d+) \(/, (m) => `Address review comments on #${m[1]}`] // prCommentsPrompt
]

export function buttonAction(text: string): string | null {
  for (const [re, label] of BUTTON_PROMPTS) {
    const m = re.exec(text)
    if (m) return label(m)
  }
  return null
}

export type OutlineEntry = { id: string; label: string }

const MAX_LABEL = 80

/**
 * One entry per message the person sent, labelled the way the chat shows it, for the chat's outline.
 * Messages the app sent on its own (automatic updates, the advisor, resuming after a restart) aren't
 * chapters the person wrote, so they're left out.
 */
export function chatOutline(items: ChatItem[]): OutlineEntry[] {
  const out: OutlineEntry[] = []
  for (const it of items) {
    if (it.kind !== 'user' || it.unsent || it.fromAdvisor || it.afterRestart || parseAutoUpdate(it.text)) continue
    out.push({ id: it.id, label: outlineLabel(it.text, (it.images?.length ?? 0) > 0) })
  }
  return out
}

function outlineLabel(text: string, hasImages: boolean): string {
  const button = buttonAction(text)
  if (button) return button
  const body = stripAddon(stripRunMarker(stripRouted(text).text).text).text
  const line = body
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('```'))
  if (!line) return hasImages ? 'Image' : 'Message'
  return line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL - 1).trimEnd()}…` : line
}
