import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  authorized,
  connectorUrl,
  DEFAULT_REMOTE_START,
  handleRpc,
  normalizeRemoteStart,
  originAllowed,
  hostAllowed,
  remotePrompt,
  sameSecret,
  sourceForLink,
  type RemoteHost,
  type RemoteStart,
  type StartRequest
} from '../src/shared/remoteStart'
import { makeHandler } from '../src/main/mcpServer'

const TOKEN = 'a'.repeat(20) + 'B_-c'.repeat(6)
const SLACK = 'https://acme.slack.com/archives/C0123ABCD/p1700000000123456'
const NOTION = 'https://www.notion.so/acme/Launch-v2-onboarding-0123456789abcdef0123456789abcdef'

function fakeHost(repos = [{ id: 'r1', name: 'web' }]) {
  const started: (StartRequest & { repoId: string })[] = []
  const host: RemoteHost = {
    repos: () => repos,
    start: async (repoId, req) => {
      started.push({ ...req, repoId })
      return { id: 'w1', title: req.title ?? 'Lisbon', repo: repos.find((r) => r.id === repoId)!.name, branch: 'me/lisbon', status: 'running' }
    },
    workspace: (id) => (id === 'w1' ? { id: 'w1', title: 'Lisbon', repo: 'web', branch: 'me/lisbon', status: 'idle', lastMessage: 'Done' } : undefined)
  }
  return { host, started }
}

const call = (name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } })
const opts = { version: '1.2.3', planFirst: true }

describe('remote start settings', () => {
  it('is off by default and makes a token only when turned on', () => {
    let made = 0
    const make = () => (made++, TOKEN)
    expect(normalizeRemoteStart(undefined, make)).toEqual(DEFAULT_REMOTE_START)
    expect(made).toBe(0)
    expect(normalizeRemoteStart({ enabled: true }, make).token).toBe(TOKEN)
    expect(made).toBe(1)
    // A token already there is kept; a bad one is replaced.
    expect(normalizeRemoteStart({ enabled: true, token: TOKEN }, () => 'x').token).toBe(TOKEN)
    expect(normalizeRemoteStart({ enabled: true, token: 'short' }, make).token).toBe(TOKEN)
  })

  it('keeps the port in the unprivileged range', () => {
    const t = () => TOKEN
    expect(normalizeRemoteStart({ port: 8080 }, t).port).toBe(8080)
    expect(normalizeRemoteStart({ port: 80 }, t).port).toBe(DEFAULT_REMOTE_START.port)
    expect(normalizeRemoteStart({ port: 70000 }, t).port).toBe(DEFAULT_REMOTE_START.port)
    expect(normalizeRemoteStart({ port: 'x' as unknown as number }, t).port).toBe(DEFAULT_REMOTE_START.port)
  })

  it('builds the connector URL with the token in the path', () => {
    expect(connectorUrl('https://choo.example.com/', TOKEN)).toBe(`https://choo.example.com/mcp/${TOKEN}`)
    expect(connectorUrl('', TOKEN)).toBe(`/mcp/${TOKEN}`)
  })
})

describe('remote start auth', () => {
  it('compares secrets exactly', () => {
    expect(sameSecret(TOKEN, TOKEN)).toBe(true)
    expect(sameSecret(TOKEN, TOKEN + 'x')).toBe(false)
    expect(sameSecret(TOKEN, TOKEN.slice(0, -1) + 'Z')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
  })

  it('takes the token from the path or a bearer header, nothing else', () => {
    expect(authorized(TOKEN, `/mcp/${TOKEN}`, undefined)).toBe(true)
    expect(authorized(TOKEN, `/mcp/${TOKEN}/`, undefined)).toBe(true)
    expect(authorized(TOKEN, `/mcp/${TOKEN}?x=1`, undefined)).toBe(true)
    expect(authorized(TOKEN, '/mcp', `Bearer ${TOKEN}`)).toBe(true)
    expect(authorized(TOKEN, '/mcp', `bearer ${TOKEN}`)).toBe(true)
    expect(authorized(TOKEN, '/mcp/wrong', undefined)).toBe(false)
    expect(authorized(TOKEN, '/mcp', undefined)).toBe(false)
    expect(authorized(TOKEN, '/mcp', 'Bearer nope')).toBe(false)
    expect(authorized(TOKEN, `/other/${TOKEN}`, undefined)).toBe(false)
    expect(authorized('', '/mcp/', undefined)).toBe(false)
  })

  it('refuses any web page', () => {
    expect(originAllowed(undefined)).toBe(true)
    expect(originAllowed('https://claude.ai')).toBe(false)
    expect(originAllowed('https://evil.example')).toBe(false)
    expect(originAllowed('http://localhost:3000')).toBe(false)
  })

  it('answers only requests addressed to this computer', () => {
    expect(hostAllowed('127.0.0.1:4567')).toBe(true)
    expect(hostAllowed('localhost:4567')).toBe(true)
    expect(hostAllowed('[::1]:4567')).toBe(true)
    expect(hostAllowed('localhost')).toBe(true)
    expect(hostAllowed('my-tunnel.trycloudflare.com')).toBe(false)
    expect(hostAllowed('localhost.evil.example')).toBe(false)
    expect(hostAllowed(undefined)).toBe(false)
  })
})

describe('links', () => {
  it('turns Slack and Notion links into workspace sources', () => {
    expect(sourceForLink(undefined)).toBeUndefined()
    expect(sourceForLink('  ')).toBeUndefined()
    expect(sourceForLink(SLACK)).toEqual({ kind: 'slack', url: SLACK })
    expect(sourceForLink(NOTION)).toEqual({ kind: 'notion', id: NOTION })
    expect(() => sourceForLink('https://example.com/task')).toThrow(/Slack message link/)
  })

  it('puts the link context before the task', () => {
    expect(remotePrompt(' Fix it ', undefined)).toBe('Fix it')
    expect(remotePrompt('Fix it', 'Read the thread')).toBe('Read the thread\n\nFix it')
  })
})

describe('handleRpc', () => {
  it('initializes with a protocol version it supports', async () => {
    const { host } = fakeHost()
    const r = (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, host, opts)) as any
    expect(r.result.protocolVersion).toBe('2025-06-18')
    expect(r.result.capabilities.tools).toBeDefined()
    expect(r.result.serverInfo).toMatchObject({ name: 'choo-choo', version: '1.2.3' })
    const old = (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, host, opts)) as any
    expect(typeof old.result.protocolVersion).toBe('string')
  })

  it('answers no body for notifications and an error for unknown methods', async () => {
    const { host } = fakeHost()
    expect(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, host, opts)).toBeNull()
    expect(((await handleRpc({ jsonrpc: '2.0', id: 2, method: 'resources/list' }, host, opts)) as any).error.code).toBe(-32601)
    expect(((await handleRpc({ id: 2, method: 'ping' } as any, host, opts)) as any).error.code).toBe(-32600)
  })

  it('lists its tools', async () => {
    const { host } = fakeHost()
    const r = (await handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, host, opts)) as any
    expect(r.result.tools.map((t: { name: string }) => t.name)).toEqual(['list_repos', 'start_workspace', 'get_workspace'])
  })

  it('starts a workspace from a Slack link, in plan mode by default', async () => {
    const { host, started } = fakeHost()
    const r = (await handleRpc(call('start_workspace', { prompt: 'Fix the flaky login test', link: SLACK }), host, opts)) as any
    expect(r.result.isError).toBeUndefined()
    expect(JSON.parse(r.result.content[0].text)).toMatchObject({ id: 'w1', repo: 'web', status: 'running' })
    expect(started[0]).toMatchObject({ repoId: 'r1', prompt: 'Fix the flaky login test', planFirst: true, source: { kind: 'slack', url: SLACK } })
  })

  it('lets the caller turn plan mode off and name the workspace', async () => {
    const { host, started } = fakeHost()
    await handleRpc(call('start_workspace', { prompt: 'Do it', plan_first: false, title: 'Launch v2 onboarding' }), host, opts)
    expect(started[0]).toMatchObject({ planFirst: false, title: 'Launch v2 onboarding', source: undefined })
  })

  it('needs a repo name when there are several, and reports bad input as tool errors', async () => {
    const { host, started } = fakeHost([
      { id: 'r1', name: 'web' },
      { id: 'r2', name: 'api' }
    ])
    const bad = async (args: Record<string, unknown>) => ((await handleRpc(call('start_workspace', args), host, opts)) as any).result
    expect((await bad({ prompt: 'x' })).content[0].text).toMatch(/Say which repo: one of web, api/)
    expect((await bad({ prompt: 'x', repo: 'nope' })).isError).toBe(true)
    expect((await bad({ prompt: '' })).content[0].text).toMatch(/prompt is required/)
    expect((await bad({ prompt: 'x', repo: 'api', link: 'https://example.com' })).isError).toBe(true)
    await handleRpc(call('start_workspace', { prompt: 'x', repo: 'API' }), host, opts)
    expect(started.map((s) => s.repoId)).toEqual(['r2'])
  })

  it('reads back a workspace it started', async () => {
    const { host } = fakeHost()
    const r = (await handleRpc(call('get_workspace', { workspace_id: 'w1' }), host, opts)) as any
    expect(JSON.parse(r.result.content[0].text).lastMessage).toBe('Done')
    expect(((await handleRpc(call('get_workspace', { workspace_id: 'zz' }), host, opts)) as any).result.isError).toBe(true)
    expect(((await handleRpc(call('nope', {}), host, opts)) as any).error.code).toBe(-32602)
  })
})

describe('HTTP handler', () => {
  let server: Server | null = null
  afterEach(() => {
    server?.close()
    server = null
  })

  async function serve(cfg: Partial<RemoteStart> = {}) {
    const { host, started } = fakeHost()
    const settings: RemoteStart = { ...DEFAULT_REMOTE_START, enabled: true, token: TOKEN, ...cfg }
    server = createServer((req, res) => void makeHandler(() => settings, host, '1.2.3')(req, res))
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()))
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
    return { base, started }
  }

  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) })

  it('serves MCP to a request with the token', async () => {
    const { base, started } = await serve()
    const init = await post(`${base}/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    expect(init.status).toBe(200)
    expect(((await init.json()) as any).result.serverInfo.name).toBe('choo-choo')
    expect((await post(`${base}/mcp/${TOKEN}`, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
    const res = await post(`${base}/mcp`, call('start_workspace', { prompt: 'Fix it' }), { Authorization: `Bearer ${TOKEN}` })
    expect(res.status).toBe(200)
    expect(started).toHaveLength(1)
  })

  it('looks like nothing is there without the token, or when off', async () => {
    const { base, started } = await serve()
    expect((await post(`${base}/mcp/nope`, call('start_workspace', { prompt: 'x' }))).status).toBe(404)
    expect((await post(`${base}/mcp`, call('start_workspace', { prompt: 'x' }))).status).toBe(404)
    expect((await fetch(`${base}/`)).status).toBe(404)
    expect(started).toHaveLength(0)
    server?.close()
    const off = await serve({ enabled: false })
    expect((await post(`${off.base}/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(404)
  })

  it('refuses browser pages from other sites, bad JSON and GET streams', async () => {
    const { base } = await serve()
    expect((await post(`${base}/mcp/${TOKEN}`, { jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://evil.example' })).status).toBe(403)
    const bad = await fetch(`${base}/mcp/${TOKEN}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' })
    expect(bad.status).toBe(400)
    expect((await fetch(`${base}/mcp/${TOKEN}`)).status).toBe(405)
  })

  it('refuses requests forwarded under another hostname, such as through a tunnel', async () => {
    const { base, started } = await serve()
    const { port } = new URL(base)
    const status = await new Promise<number>((ok, fail) => {
      const req = request({ host: '127.0.0.1', port: Number(port), path: `/mcp/${TOKEN}`, method: 'POST', headers: { Host: 'my-tunnel.trycloudflare.com', 'Content-Type': 'application/json' } }, (res) => {
        res.resume()
        ok(res.statusCode ?? 0)
      })
      req.on('error', fail)
      req.end(JSON.stringify(call('start_workspace', { prompt: 'x' })))
    })
    expect(status).toBe(403)
    expect(started).toHaveLength(0)
  })
})
