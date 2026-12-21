import { REVIEW_CRITERIA } from './agentRules'

/** Review prompts the Review tab and automations both send. */

export const COMMENTS_FORMAT = [
  'Summarize briefly, then end your reply with every comment in a single ```json block: an array of',
  '{"file": "path/from/repo/root", "startLine": <first line, only for a range>, "line": <last line>, "severity": "high" | "medium" | "low", "tldr": "the gist", "message": "the comment", "suggestion": "replacement code"}.',
  '- Line numbers are in the new version of the file, on lines this branch added or changed where you can.',
  '- Write "message" as the review comment to the PR\'s author: what is wrong and why, in a sentence or two, plain and specific.',
  '- Set "tldr" to the gist of the comment in under 12 words, for a list the reviewer scans ("Retry loop never stops when the token expires").',
  '- Whenever a concrete code change fixes it, set "suggestion" to the exact code that replaces lines startLine through line (or just line), with the file\'s indentation, ready to post as a GitHub suggested change. Leave "suggestion" out when no exact change applies, when the fix spans other places, or when the code would contain three backticks in a row.',
  'Use [] when there is nothing to comment on.'
]

/** The person reads, edits and posts these comments themselves; the agent only drafts them. */
export const DRAFT_ONLY =
  'You are drafting review comments for me to check, edit and post on the pull request myself. Do not post anything to GitHub (no `gh pr review`, `gh pr comment` or `gh api` calls that write) and do not change any files.'

export const diffScope = (base: string) =>
  `the changes on this branch compared to \`${base}\` (use \`git diff $(git merge-base HEAD ${base})\` plus uncommitted and untracked files)`

/**
 * The Review tab's "Draft review comments" prompt: findings come back as ready-to-post PR comments with
 * suggested changes. With the reviewer agent on, it adds the reviewer's stricter rules; `memory` is the
 * project memory block (memoryForReview in shared/reviewLessons.ts).
 */
export const REVIEW_PROMPT = (base: string, strict = false, memory = '') =>
  [
    `Review ${diffScope(base)}.`,
    DRAFT_ONLY,
    ...(memory ? ['', memory, ''] : []),
    'Look for bugs, missed edge cases, security problems, and code that does not match the conventions of this repo.',
    ...(strict ? ['', REVIEW_CRITERIA, ''] : []),
    ...COMMENTS_FORMAT
  ].join('\n')

