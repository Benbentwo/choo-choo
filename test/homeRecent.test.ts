import { describe, expect, it } from 'vitest'
import { mentionThreadPrompt, parseMentions, recentWork, type ChatActivity } from '../src/shared/homeRecent'
import { threadTitle } from '../src/shared/projects'
import { allowedMentionTool } from '../src/main/mentions'
import type { Chat, Repo, RepoGroup, Workspace } from '../src/shared/types'

const NOW = Date.parse('2026-12-03T12:00:00Z')
const H = 3600_000
const repo = (id: string, extra: Partial<Repo> = {}) => ({ id, name: id, path: `/r/${id}`, defaultBranch: 'main', ...extra }) as Repo
const ws = (id: string, repoId: string, extra: Partial<Workspace> = {}) => ({ id, repoId, name: id, branch: id, baseRef: 'main', path: `/w/${id}`, title: `Title ${id}`, createdAt: 0, ...extra }) as Workspace
const chat = (id: string, workspaceId: string, extra: Partial<Chat> = {}) => ({ id, workspaceId, title: `Chat ${id}`, model: 'opus', effort: 'high', status: 'idle', createdAt: 0, ...extra }) as Chat
const act = (hoursAgo: number, snippet = 'hi', from: ChatActivity['from'] = 'claude'): ChatActivity => ({ ts: NOW - hoursAgo * H, snippet, from })

describe('recentWork', () => {
  const repos = [repo('web'), repo('api'), repo('old', { hidden: true })]
  const groups: RepoGroup[] = [{ id: 'g', name: 'Trip checkout', repoIds: ['web', 'api'], createdAt: 0 }]

  it('lists workspaces and project threads newest first, with the project name and latest chat', () => {
    const workspaces = [ws('a', 'web'), ws('b', 'api'), ws('orch', 'web', { orchestrator: true, groupId: 'g' })]
    const chats = [chat('a1', 'a'), chat('a2', 'a'), chat('b1', 'b'), chat('t1', 'orch', { thread: true, title: 'Launch v2 onboarding' }), chat('main', 'orch')]
    const activity = { a1: act(5), a2: act(1, 'Pushed the fix', 'claude'), b1: act(3), t1: act(2, 'Can you also add a test?', 'you'), main: act(0.1) }
    const out = recentWork({ workspaces, chats, repos, groups, activity }, NOW)
    expect(out.map((i) => i.id)).toEqual(['a', 't1', 'b'])
    expect(out[0]).toMatchObject({ kind: 'workspace', chatId: 'a2', where: 'web', snippet: 'Pushed the fix', repoId: 'web' })
    expect(out[1]).toMatchObject({ kind: 'thread', chatId: 't1', title: 'Launch v2 onboarding', from: 'you', where: 'Trip checkout' })
  })

  it('leaves out archived workspaces, hidden repos, resolved threads, review chats and old work', () => {
    const workspaces = [ws('arch', 'web', { archived: true }), ws('hid', 'old'), ws('rev', 'web'), ws('stale', 'web'), ws('orch', 'web', { orchestrator: true, groupId: 'g' })]
    const chats = [chat('x', 'arch'), chat('y', 'hid'), chat('r', 'rev', { review: true }), chat('s', 'stale'), chat('t', 'orch', { thread: true, resolved: true })]
    const activity = { x: act(1), y: act(1), r: act(1), s: act(24 * 20), t: act(1) }
    expect(recentWork({ workspaces, chats, repos, groups, activity }, NOW)).toEqual([])
  })

  it('folds a thread\'s workspaces into its row, and their activity moves the thread up', () => {
    const workspaces = [ws('orch', 'web', { orchestrator: true, groupId: 'g' }), ws('tw', 'web', { threadId: 't1' }), ws('solo', 'web'), ws('gone', 'api', { threadId: 't2' })]
    const chats = [chat('t1', 'orch', { thread: true }), chat('t2', 'orch', { thread: true, resolved: true }), chat('twc', 'tw'), chat('soloc', 'solo'), chat('gonec', 'gone')]
    const activity = { t1: act(24 * 30), twc: act(1), soloc: act(2), t2: act(1), gonec: act(3) }
    const out = recentWork({ workspaces, chats, repos, groups, activity }, NOW)
    expect(out.map((i) => i.id)).toEqual(['t1', 'solo', 'gone'])
    expect(out[0].lastActive).toBe(NOW - H)
    // A workspace no project thread started is shown by its repo; a resolved thread's workspace by its project.
    expect(out[1].where).toBe('web')
    expect(out[2].where).toBe('Trip checkout')
  })

  it('caps the list', () => {
    const workspaces = Array.from({ length: 15 }, (_, i) => ws(`w${i}`, 'web'))
    const chats = workspaces.map((w) => chat(`c${w.id}`, w.id))
    const activity = Object.fromEntries(chats.map((c, i) => [c.id, act(i)]))
    expect(recentWork({ workspaces, chats, repos, groups, activity }, NOW, { limit: 4 }).map((i) => i.id)).toEqual(['w0', 'w1', 'w2', 'w3'])
  })
})

describe('parseMentions', () => {
  it('keeps Slack and Notion links, newest first, and drops anything else', () => {
    const { items, sources } = parseMentions(
      {
        sources: ['slack', 'notion', 'email'],
        items: [
          { source: 'notion', title: 'Launch v2 onboarding', url: 'https://www.notion.so/acme/Launch-v2-123', where: 'Roadmap', at: '2026-12-02T10:00:00Z' },
          { source: 'slack', title: 'Can you review the checkout PR?', url: 'https://example.slack.com/archives/C1/p123', who: 'maya-chen', at: '2026-12-03T09:00:00Z' },
          { source: 'slack', title: 'Wrong host', url: 'https://evil.example.com/slack' },
          { source: 'slack', title: 'Lookalike host', url: 'https://evilslack.com/archives/C1/p1' },
          { source: 'notion', title: 'Lookalike notion', url: 'https://notnotion.so/page' },
          { source: 'notion', title: 'Not https', url: 'http://notion.so/x' },
          { source: 'jira', title: 'Other', url: 'https://x.atlassian.net/1' },
          { source: 'slack', title: '', url: 'https://example.slack.com/archives/C1/p1' },
          'junk'
        ]
      },
      NOW
    )
    expect(sources).toEqual(['slack', 'notion'])
    expect(items.map((i) => i.title)).toEqual(['Can you review the checkout PR?', 'Launch v2 onboarding'])
    expect(items[0]).toMatchObject({ source: 'slack', who: 'maya-chen', at: Date.parse('2026-12-03T09:00:00Z') })
  })

  it('handles a reply with no JSON', () => {
    expect(parseMentions(null)).toEqual({ items: [], sources: [] })
  })
})

describe('mentionThreadPrompt', () => {
  it('leads with the summary so the thread is named after it, and carries the link', () => {
    const text = mentionThreadPrompt({ source: 'slack', title: 'Review the signup copy', url: 'https://acme.slack.com/archives/C1/p1', where: '#web-team', who: 'Sam' })
    expect(threadTitle(text)).toBe('Review the signup copy')
    expect(text).toContain('#web-team · Sam')
    expect(text).toContain('https://acme.slack.com/archives/C1/p1')
    expect(text).toContain('Slack tools')
  })

  it('skips the where/who line when there is none', () => {
    const text = mentionThreadPrompt({ source: 'notion', title: 'Launch v2 onboarding', url: 'https://www.notion.so/acme/Launch-v2-123' })
    expect(text.split('\n')[1]).toMatch(/^This Notion page mentions me/)
  })
})

describe('allowedMentionTool', () => {
  it('lets through only read-only Slack and Notion MCP tools', () => {
    for (const t of ['mcp__Slack__slack_search_public_and_private', 'mcp__Slack__slack_read_thread', 'mcp__Notion__notion-search', 'mcp__Notion__notion-fetch', 'mcp__claude_ai_Slack__slack_read_channel']) expect(allowedMentionTool(t), t).toBe(true)
    for (const t of ['mcp__Slack__slack_send_message', 'mcp__Slack__slack_add_reaction', 'mcp__Notion__notion-update-page', 'mcp__Notion__notion-create-comment', 'mcp__github__search_code', 'Bash', 'Read', 'WebFetch'])
      expect(allowedMentionTool(t), t).toBe(false)
  })
})
