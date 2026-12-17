/**
 * The PRs page: open pull requests across GitHub that wait on the person's review, or that they opened.
 * Read through the signed-in gh CLI, like every other GitHub call in the app.
 */

import type { LinkPreview } from './githubLink'
import type { LinkPreviewResult } from './types'

/**
 * Why a PR is in the list. `review`: your review is requested now. `reviewed`: you reviewed it
 * (GitHub drops the request once you do). `involved`: you're assigned or mentioned on it. A PR can have several.
 */
export type PrRole = 'review' | 'reviewed' | 'involved' | 'mine'

/** What changed for you on a PR you review (shared/reviewWatch.ts). */
export interface PrUpdate {
  /** Changed for you since you last looked: bold with a dot, and counted as new. */
  fresh: boolean
  /** Why it matters, e.g. "3 files changed since your review". */
  reasons: { kind: string; label: string }[]
  /** What the last update was when it didn't matter, e.g. "merged main, the PR's own changes are the same". */
  quiet?: string
  /** Your latest review: APPROVED, CHANGES_REQUESTED or COMMENTED. */
  myReview?: string
}

export interface InboxPr {
  /** owner/repo */
  repo: string
  number: number
  title: string
  url: string
  author: string
  isDraft: boolean
  headRefName: string
  isCrossRepository: boolean
  updatedAt: string
  additions: number
  deletions: number
  /** APPROVED, CHANGES_REQUESTED, REVIEW_REQUIRED, or null. */
  reviewDecision: string | null
  /** SUCCESS, FAILURE, PENDING, ERROR, EXPECTED, or null when there are no checks. */
  checks: string | null
  roles: PrRole[]
  /** The PR's head commit. */
  headRefOid?: string
  /** The branch it merges into. */
  baseRefName?: string
  /** True when the signed-in user is directly requested as a reviewer; false when only requested via a team. */
  requestedDirectly?: boolean
  /** GitHub team slugs requested to review this PR. */
  requestedTeams?: string[]
  /** True when the signed-in user is listed in the PR's Assignees. */
  assignedToMe?: boolean
  /** Review updates for PRs you review; missing when there is nothing to say. */
  update?: PrUpdate
  /** The local project for this repo, when it has been added to Choo Choo. */
  repoId?: string
  /** An open workspace already checked out on this PR's branch. */
  workspaceId?: string
}

export interface PrInbox {
  prs: InboxPr[]
  fetchedAt: number
}

const FIELDS = `... on PullRequest {
        number title url isDraft headRefName headRefOid baseRefName isCrossRepository updatedAt additions deletions reviewDecision
        author { login }
        repository { nameWithOwner }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }`

const REVIEW_REQUESTS_FIELD = `reviewRequests(first: 10) { nodes { requestedReviewer { __typename ... on User { login } ... on Team { slug name } } } }`
/** Asked for alongside the `involved` search, in the same request: PRs that list you as an assignee. */
const ASSIGNED_SEARCH = 'is:open is:pr archived:false assignee:@me -author:@me'

const SEARCH: Record<PrRole, string> = {
  review: 'is:open is:pr archived:false review-requested:@me',
  reviewed: 'is:open is:pr archived:false reviewed-by:@me -author:@me',
  // Only mentions: `involves:@me` also matches PRs you merely commented on, which would announce your own comment as a mention.
  involved: 'is:open is:pr archived:false mentions:@me -author:@me',
  mine: 'is:open is:pr archived:false author:@me'
}

/**
 * One search per call, newest first. Both lists of 100 with CI status in one query made GitHub
 * time out (HTTP 502 after about 10 s), so they go as smaller requests. `archived:false`
 * keeps PRs in archived repos out. The `review` search asks for `viewer` and `reviewRequests`
 * so direct vs team review requests can be told apart; `involved` (mentions) also runs an `assigned` search.
 */
export function prInboxQuery(role: PrRole, first: number): string {
  const fields = role === 'review' ? `${FIELDS.replace(/\}$/, '')} ${REVIEW_REQUESTS_FIELD} }` : FIELDS
  const assigned = role === 'involved' ? `\n  assigned: search(query: "${ASSIGNED_SEARCH} sort:updated-desc", type: ISSUE, first: ${first}) { nodes { ${fields} } }` : ''
  return `query {
  ${role === 'review' ? 'viewer { login }\n  ' : ''}${role}: search(query: "${SEARCH[role]} sort:updated-desc", type: ISSUE, first: ${first}) { nodes { ${fields} } }${assigned}
}`
}

interface RawReviewer {
  __typename?: string
  login?: string
  slug?: string
  name?: string
}

interface RawPr {
  number?: number
  title: string
  url: string
  isDraft: boolean
  headRefName: string
  headRefOid?: string
  baseRefName?: string
  isCrossRepository: boolean
  updatedAt: string
  additions: number
  deletions: number
  reviewDecision: string | null
  author: { login: string } | null
  repository: { nameWithOwner: string }
  commits?: { nodes: ({ commit: { statusCheckRollup: { state: string } | null } } | null)[] | null }
  reviewRequests?: { nodes: ({ requestedReviewer?: RawReviewer | null } | null)[] | null } | null
}

type Nodes = { nodes: (RawPr | null)[] | null }
type Raw = { data?: { viewer?: { login?: string } | null; review?: Nodes; reviewed?: Nodes; involved?: Nodes; assigned?: Nodes; mine?: Nodes } }

/** Merges the searches into one list, newest activity first, with each PR once. */
export function parsePrInbox(raw: Raw): InboxPr[] {
  const viewer = raw.data?.viewer?.login?.toLowerCase()
  const byKey = new Map<string, InboxPr>()
  const add = (nodes: (RawPr | null)[] | null | undefined, role: PrRole, assigned = false) => {
    for (const n of nodes ?? []) {
      if (!n || typeof n.number !== 'number' || !n.repository) continue
      const key = `${n.repository.nameWithOwner}#${n.number}`
      const seen = byKey.get(key)
      if (seen) {
        if (!seen.roles.includes(role)) seen.roles.push(role)
        if (assigned) seen.assignedToMe = true
        continue
      }
      const reqNodes = n.reviewRequests?.nodes
      let requestedDirectly: boolean | undefined
      let requestedTeams: string[] | undefined
      if (reqNodes) {
        const users: string[] = []
        const teams: string[] = []
        for (const r of reqNodes) {
          const rev = r?.requestedReviewer
          if (!rev) continue
          if (rev.__typename === 'Team' || (!rev.login && (rev.slug || rev.name))) {
            const t = rev.slug || rev.name
            if (t && !teams.includes(t)) teams.push(t)
          } else if (rev.login) {
            users.push(rev.login)
          }
        }
        if (viewer) requestedDirectly = users.some((u) => u.toLowerCase() === viewer)
        if (teams.length) requestedTeams = teams
      }
      byKey.set(key, {
        repo: n.repository.nameWithOwner,
        number: n.number,
        title: n.title,
        url: n.url,
        author: n.author?.login ?? 'ghost',
        isDraft: n.isDraft,
        headRefName: n.headRefName,
        ...(n.headRefOid ? { headRefOid: n.headRefOid } : {}),
        ...(n.baseRefName ? { baseRefName: n.baseRefName } : {}),
        ...(requestedDirectly !== undefined ? { requestedDirectly } : {}),
        ...(requestedTeams ? { requestedTeams } : {}),
        ...(assigned ? { assignedToMe: true } : {}),
        isCrossRepository: n.isCrossRepository,
        updatedAt: n.updatedAt,
        additions: n.additions ?? 0,
        deletions: n.deletions ?? 0,
        reviewDecision: n.reviewDecision ?? null,
        checks: n.commits?.nodes?.[0]?.commit.statusCheckRollup?.state ?? null,
        roles: [role]
      })
    }
  }
  add(raw.data?.review?.nodes, 'review')
  add(raw.data?.reviewed?.nodes, 'reviewed')
  add(raw.data?.assigned?.nodes, 'involved', true)
  add(raw.data?.involved?.nodes, 'involved')
  add(raw.data?.mine?.nodes, 'mine')
  return [...byKey.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export type PrFilter = 'review' | 'updated' | 'mine' | 'all'

/** On the To review list: your review is asked for, you've reviewed it, or you're assigned to it. */
export const isReviewing = (p: Pick<InboxPr, 'roles' | 'assignedToMe'>) => p.roles.includes('review') || p.roles.includes('reviewed') || !!p.assignedToMe

export function matchesFilter(p: InboxPr, filter: PrFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'review') return isReviewing(p)
  if (filter === 'updated') return !!p.update?.fresh
  return p.roles.includes('mine')
}

/** PRs not hidden by the PRs page filter: an entry is an org ("owner") or a repo ("owner/repo"), any case. */
export function visiblePrs(prs: InboxPr[], hidden: string[] | undefined): InboxPr[] {
  if (!hidden?.length) return prs
  const h = new Set(hidden.map((x) => x.toLowerCase()))
  return prs.filter((p) => {
    const repo = p.repo.toLowerCase()
    return !h.has(repo) && !h.has(repo.split('/')[0])
  })
}

/**
 * The project a repo's PRs open in by default (Settings.prsDefaultProject), or undefined when none is set
 * or the project is gone. `repo` is "owner/repo", any case.
 */
export function defaultProjectFor(repo: string, defaults: Record<string, string> | undefined, groupIds: string[]): string | undefined {
  const id = defaults?.[repo.toLowerCase()]
  return id && groupIds.includes(id) ? id : undefined
}

/** Settings.prsDefaultProject with `repo`'s default set to `groupId`, or removed with null. */
export function withDefaultProject(defaults: Record<string, string> | undefined, repo: string, groupId: string | null): Record<string, string> {
  const next = { ...defaults }
  if (groupId) next[repo.toLowerCase()] = groupId
  else delete next[repo.toLowerCase()]
  return next
}

/** Orgs and their repos among these PRs, with counts, for the filter menu. Sorted by name. */
export function orgsAndRepos(prs: InboxPr[]): { org: string; count: number; repos: { repo: string; count: number }[] }[] {
  const orgs = new Map<string, Map<string, number>>()
  for (const p of prs) {
    const org = p.repo.split('/')[0]
    const repos = orgs.get(org) ?? new Map<string, number>()
    repos.set(p.repo, (repos.get(p.repo) ?? 0) + 1)
    orgs.set(org, repos)
  }
  return [...orgs]
    .map(([org, repos]) => ({ org, count: [...repos.values()].reduce((a, b) => a + b, 0), repos: [...repos].map(([repo, count]) => ({ repo, count })).sort((a, b) => a.repo.localeCompare(b.repo)) }))
    .sort((a, b) => a.org.localeCompare(b.org))
}

/** Groups by repo. Repos are ordered by their most recently updated PR; PRs keep their order. */
export function groupByRepo(prs: InboxPr[], filter: PrFilter): { repo: string; prs: InboxPr[] }[] {
  const groups = new Map<string, InboxPr[]>()
  for (const p of prs) {
    if (!matchesFilter(p, filter)) continue
    const list = groups.get(p.repo) ?? []
    list.push(p)
    groups.set(p.repo, list)
  }
  return [...groups.entries()].map(([repo, prs]) => ({ repo, prs }))
}

/** The local branch a workspace for this PR uses; matches how the main process checks PRs out. */
export function prBranch(pr: Pick<InboxPr, 'number' | 'headRefName' | 'isCrossRepository'>): string {
  return pr.isCrossRepository ? `pr-${pr.number}` : pr.headRefName
}

/** A PR from a GitHub link's preview, shaped like a PRs-page row so it opens the same way. */
export function inboxPr(p: Extract<LinkPreview, { kind: 'pr' }>, r: Pick<LinkPreviewResult, 'repoId' | 'workspaceId'>): InboxPr {
  return {
    repo: p.repo,
    number: p.number,
    title: p.title,
    url: p.url,
    author: p.author,
    isDraft: p.state === 'draft',
    headRefName: p.head,
    baseRefName: p.base,
    isCrossRepository: p.isCrossRepository,
    updatedAt: p.updatedAt,
    additions: p.additions,
    deletions: p.deletions,
    reviewDecision: null,
    checks: null,
    roles: [],
    ...(r.repoId ? { repoId: r.repoId } : {}),
    ...(r.workspaceId ? { workspaceId: r.workspaceId } : {}),
  }
}
