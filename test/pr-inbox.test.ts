import { describe, it, expect } from 'vitest'
import { defaultProjectFor, withDefaultProject, groupByRepo, inboxPr, orgsAndRepos, parsePrInbox, prBranch, prInboxQuery, visiblePrs } from '../src/shared/prInbox'

const node = (repo: string, number: number, updatedAt: string, extra: Record<string, unknown> = {}) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  isDraft: false,
  headRefName: `feature-${number}`,
  isCrossRepository: false,
  updatedAt,
  additions: 3,
  deletions: 1,
  reviewDecision: null,
  author: { login: 'someone' },
  repository: { nameWithOwner: repo },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
  ...extra
})

describe('parsePrInbox', () => {
  it('merges both searches, keeps each PR once with both roles, newest first', () => {
    const prs = parsePrInbox({
      data: {
        review: { nodes: [node('a/one', 1, '2026-11-01T00:00:00Z'), node('b/two', 7, '2026-11-03T00:00:00Z'), null, {} as never] },
        mine: { nodes: [node('b/two', 7, '2026-11-03T00:00:00Z'), node('a/one', 2, '2026-11-02T00:00:00Z', { author: null, commits: { nodes: [] } })] }
      }
    })
    expect(prs.map((p) => `${p.repo}#${p.number}`)).toEqual(['b/two#7', 'a/one#2', 'a/one#1'])
    expect(prs[0].roles).toEqual(['review', 'mine'])
    expect(prs[0].checks).toBe('SUCCESS')
    expect(prs[1]).toMatchObject({ roles: ['mine'], author: 'ghost', checks: null })
  })

  it('handles a missing or empty response', () => {
    expect(parsePrInbox({})).toEqual([])
    expect(parsePrInbox({ data: { review: { nodes: null } } })).toEqual([])
  })

  it('tells direct review requests from team-only review requests', () => {
    const prs = parsePrInbox({
      data: {
        viewer: { login: 'Alex' },
        review: {
          nodes: [
            node('a/one', 10, '2026-11-05T00:00:00Z', {
              reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'Team', slug: 'frontend', name: 'Frontend' } }] }
            }),
            node('a/one', 11, '2026-11-06T00:00:00Z', {
              reviewRequests: {
                nodes: [
                  { requestedReviewer: { __typename: 'User', login: 'alex' } },
                  { requestedReviewer: { __typename: 'Team', slug: 'core' } }
                ]
              }
            })
          ]
        }
      }
    })
    expect(prs.find((p) => p.number === 10)).toMatchObject({ requestedDirectly: false, requestedTeams: ['frontend'] })
    expect(prs.find((p) => p.number === 11)).toMatchObject({ requestedDirectly: true, requestedTeams: ['core'] })
  })

  it('parses mentioned and assigned PRs, marking the assigned ones', () => {
    const prs = parsePrInbox({
      data: {
        viewer: { login: 'Alex' },
        assigned: { nodes: [node('a/one', 20, '2026-11-05T00:00:00Z')] },
        involved: { nodes: [node('a/one', 20, '2026-11-05T00:00:00Z'), node('a/one', 21, '2026-11-06T00:00:00Z')] }
      }
    })
    expect(prs.find((p) => p.number === 20)).toMatchObject({ roles: ['involved'], assignedToMe: true })
    expect(prs.find((p) => p.number === 21)).toMatchObject({ roles: ['involved'] })
    expect(prs.find((p) => p.number === 21)?.assignedToMe).toBeUndefined()
  })

  it('looks for mentions and assignments, not every PR you commented on', () => {
    const q = prInboxQuery('involved', 50)
    expect(q).toContain('mentions:@me')
    expect(q).toContain('assigned: search(query: "is:open is:pr archived:false assignee:@me -author:@me')
    expect(q).not.toContain('involves:@me')
  })
})

describe('groupByRepo', () => {
  const prs = parsePrInbox({
    data: {
      review: { nodes: [node('a/one', 1, '2026-11-01T00:00:00Z'), node('b/two', 7, '2026-11-03T00:00:00Z')] },
      mine: { nodes: [node('a/one', 2, '2026-11-04T00:00:00Z')] }
    }
  })
  it('filters by role and orders repos by their latest PR', () => {
    expect(groupByRepo(prs, 'review').map((g) => [g.repo, g.prs.map((p) => p.number)])).toEqual([
      ['b/two', [7]],
      ['a/one', [1]]
    ])
    expect(groupByRepo(prs, 'mine').map((g) => g.repo)).toEqual(['a/one'])
    expect(groupByRepo(prs, 'all').map((g) => [g.repo, g.prs.map((p) => p.number)])).toEqual([
      ['a/one', [2, 1]],
      ['b/two', [7]]
    ])
  })
})

describe('prBranch', () => {
  it('uses the head branch, or pr-N for forks', () => {
    expect(prBranch({ number: 4, headRefName: 'fix', isCrossRepository: false })).toBe('fix')
    expect(prBranch({ number: 4, headRefName: 'main', isCrossRepository: true })).toBe('pr-4')
  })
})

describe('prInboxQuery', () => {
  it('asks for review requests or own PRs, open and not archived, newest first', () => {
    expect(prInboxQuery('review', 50)).toContain('review: search(query: "is:open is:pr archived:false review-requested:@me sort:updated-desc"')
    expect(prInboxQuery('mine', 20)).toContain('mine: search(query: "is:open is:pr archived:false author:@me sort:updated-desc", type: ISSUE, first: 20)')
  })
})

describe('PRs page filter', () => {
  const prs = parsePrInbox({
    data: {
      review: { nodes: [node('Work/api', 1, '2026-11-09T10:00:00Z'), node('Work/web', 2, '2026-11-09T09:00:00Z')] },
      mine: { nodes: [node('me/side-project', 3, '2026-11-09T08:00:00Z')] }
    }
  })

  it('hides a whole org or a single repo, ignoring case', () => {
    expect(visiblePrs(prs, ['ME']).map((p) => p.number)).toEqual([1, 2])
    expect(visiblePrs(prs, ['work/web']).map((p) => p.number)).toEqual([1, 3])
    expect(visiblePrs(prs, undefined)).toHaveLength(3)
  })

  it('lists orgs and repos with counts for the menu', () => {
    expect(orgsAndRepos(prs)).toEqual([
      { org: 'me', count: 1, repos: [{ repo: 'me/side-project', count: 1 }] },
      { org: 'Work', count: 2, repos: [{ repo: 'Work/api', count: 1 }, { repo: 'Work/web', count: 1 }] }
    ])
  })
})

describe('inboxPr', () => {
  const preview = {
    kind: 'pr' as const,
    repo: 'acme/widgets',
    number: 12,
    title: 'Launch v2 onboarding',
    state: 'draft' as const,
    author: 'someone',
    updatedAt: '2026-12-01T00:00:00Z',
    additions: 3,
    deletions: 1,
    changedFiles: 1,
    comments: 0,
    base: 'main',
    head: 'onboarding-v2',
    isCrossRepository: true,
    checks: null,
    review: null,
    url: 'https://github.com/acme/widgets/pull/12'
  }
  it('shapes a link preview like a PRs-page row, keeping the local repo and workspace', () => {
    const p = inboxPr(preview, { repoId: 'r1', workspaceId: 'w1' })
    expect(p).toMatchObject({ repo: 'acme/widgets', number: 12, isDraft: true, headRefName: 'onboarding-v2', baseRefName: 'main', isCrossRepository: true, repoId: 'r1', workspaceId: 'w1', roles: [] })
    expect(prBranch(p)).toBe(prBranch({ number: 12, headRefName: 'onboarding-v2', isCrossRepository: true }))
  })
  it('leaves repo and workspace out when the repo is not in the app yet', () => {
    const p = inboxPr({ ...preview, state: 'open' }, {})
    expect(p.isDraft).toBe(false)
    expect('repoId' in p || 'workspaceId' in p).toBe(false)
  })
})

describe('default project per repo', () => {
  it('sets, reads in any case and clears a repo default', () => {
    const d = withDefaultProject(undefined, 'Acme/Web', 'g1')
    expect(d).toEqual({ 'acme/web': 'g1' })
    expect(defaultProjectFor('acme/WEB', d, ['g1'])).toBe('g1')
    expect(withDefaultProject(d, 'acme/web', null)).toEqual({})
  })
  it('ignores a project that no longer exists, and repos with no default', () => {
    expect(defaultProjectFor('acme/web', { 'acme/web': 'gone' }, ['g1'])).toBeUndefined()
    expect(defaultProjectFor('acme/api', { 'acme/web': 'g1' }, ['g1'])).toBeUndefined()
    expect(defaultProjectFor('acme/api', undefined, ['g1'])).toBeUndefined()
  })
})
