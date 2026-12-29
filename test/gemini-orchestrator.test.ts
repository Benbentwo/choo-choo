import { describe, it, expect, vi, afterAll } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'choo-gemini-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))

const sdk = await import('@anthropic-ai/claude-agent-sdk')
const orch = await import('../src/main/orchestrator')
const store = await import('../src/main/store')
const localMcp = await import('../src/main/localMcp')
const g = await import('../src/shared/geminiOrchestrator')
const lock = await import('../src/shared/checkoutLock')
import type { Chat, Workspace } from '../src/shared/types'

const repo = orch.repoScope({ id: 'r1', name: 'game', path: '/repos/game', defaultBranch: 'main' })

/** queryOptions with the real SDK, captured the way agent.ts does for Gemini. */
function captured(host: Record<string, unknown> = {}) {
  const o = orch.queryOptions(g.captureSdk(sdk), repo, { pendingChatIds: () => new Set(), ...host } as never) as {
    mcpServers: Record<string, unknown>
    systemPrompt: { append: string }
  }
  const server = o.mcpServers.choo
  if (!g.isCaptured(server)) throw new Error('not captured')
  return { o, server }
}

describe('which models run project chats', () => {
  it('keeps Claude, and Gemini only with the switch', () => {
    expect(g.orchestratorModel('sonnet', {})).toBe('sonnet')
    expect(g.orchestratorModel('gemini', {})).toBe('opus')
    expect(g.orchestratorModelOk('gemini', { experimentalGeminiOrchestrator: true })).toBe(true)
    expect(g.orchestratorModel('codex', { experimentalGeminiOrchestrator: true })).toBe('opus')
  })
})

describe('orchestrator tools outside the Agent SDK', () => {
  it('captures every tool with a JSON schema', () => {
    const { server } = captured()
    const set = g.toolsetFrom(server, { ask: async () => true })
    const names = set.tools().map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['list_workspaces', 'start_workspace', 'message_workspace', 'read_workspace', 'wait_for_workspaces', 'pr_status', 'update_memory']))
    const start = set.tools().find((t) => t.name === 'start_workspace')!.inputSchema as { type: string; properties: Record<string, unknown>; required: string[]; $schema?: string }
    expect(start.type).toBe('object')
    expect(Object.keys(start.properties)).toEqual(expect.arrayContaining(['task', 'model', 'plan_first', 'scope', 'commit']))
    expect(start.required).toEqual(['task'])
    expect(start.$schema).toBeUndefined()
  })

  it('checks arguments, asks with the Claude tool id, and runs the handler', async () => {
    store.load()
    const asked: string[] = []
    let allow = false
    const { server } = captured()
    const set = g.toolsetFrom(server, { ask: async (id) => (asked.push(id), allow) })
    expect((await set.call('update_memory', { content: 42 }))!.isError).toBe(true)
    expect(asked).toEqual([])
    const no = await set.call('update_memory', { content: '- likes small PRs' })
    expect(no!.content[0].text).toMatch(/declined/)
    expect(asked).toEqual(['mcp__choo__update_memory'])
    allow = true
    expect((await set.call('update_memory', { content: '- likes small PRs' }))!.content[0].text).toMatch(/Saved memory/)
    expect(orch.readMemory(repo)).toBe('- likes small PRs')
    expect(await set.call('no_such_tool', {})).toBeNull()
  })
})

describe('Gemini CLI settings for an orchestrator turn', () => {
  const server = { alias: g.geminiAlias('addon_plan'), command: '/app', args: ['/b.cjs'], env: { CHOO_MCP_TOKEN: 't' }, timeoutMs: 60_000 }
  it('adds trusted servers, and denies the write tools by policy', () => {
    const out = g.geminiOrchestratorSettings([server]) as { mcpServers: Record<string, { trust?: boolean; command: string; timeout: number }> }
    expect(Object.keys(out.mcpServers)).toEqual(['addon-plan'])
    expect(out.mcpServers['addon-plan']).toMatchObject({ command: '/app', trust: true, timeout: 60_000 })
    const policy = g.geminiOrchestratorPolicy()
    for (const t of ['write_file', 'replace', 'save_memory']) expect(policy).toContain(`toolName = "${t}"\ndecision = "deny"`)
  })

  it('sends the instructions on a new session and again only when they change', () => {
    const first = g.orchestratorTurn({ instructions: 'Route work.', newSession: true, memoryPrefix: '<project-memory/>', prompt: 'hi' })
    expect(first.text).toMatch(/^<choo-choo-instructions>[\s\S]*Route work\.[\s\S]*<\/choo-choo-instructions>\n\n<project-memory\/>\n\nhi$/)
    expect(g.orchestratorTurn({ instructions: 'Route work.', newSession: false, lastHash: first.hash, prompt: 'next' }).text).toBe('next')
    expect(g.orchestratorTurn({ instructions: 'Route more.', newSession: false, lastHash: first.hash, prompt: 'next' }).text).toContain('Route more.')
    expect(g.orchestratorTurn({ instructions: 'Route work.', repoDirs: ['/repos/game'], newSession: true, prompt: 'x' }).text).toContain('readable at: /repos/game')
  })

  it('tells the orchestrator about shared checkouts, and names the repos to read', () => {
    const { o } = captured()
    expect(o.systemPrompt.append).toContain('checkout: shared')
    expect((o as unknown as { readDirs: string[] }).readDirs).toEqual(['/repos/game'])
  })
})

describe('local tool server', () => {
  localMcp.configure({ dir: join(home, 'local-mcp'), version: '9.9.9', runtime: process.execPath })
  afterAll(() => localMcp.stop())

  /** Starts the bridge the way Gemini CLI or another app would, and talks MCP to it over stdio. */
  function bridge(env: Record<string, string>) {
    // The launcher clients run, which starts the bridge on the configured runtime (here Node itself).
    // Node won't start a .cmd without a shell on Windows; MCP clients do the same (cross-spawn).
    const win = process.platform === 'win32'
    const p = spawn(win ? `"${localMcp.launcherPath()}"` : localMcp.launcherPath(), [], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], shell: win })
    let buf = ''
    const waiting = new Map<number, (v: unknown) => void>()
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (d: string) => {
      buf += d
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i)) as { id: number }
        buf = buf.slice(i + 1)
        waiting.get(msg.id)?.(msg)
      }
    })
    let id = 0
    const rpc = (method: string, params: unknown = {}) =>
      new Promise<Record<string, any>>((resolve) => {
        const n = ++id
        waiting.set(n, resolve as never)
        p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`)
      })
    const exited = new Promise<number | null>((r) => p.on('exit', r))
    return { rpc, exited, kill: () => p.kill() }
  }

  const set = {
    name: 'choo',
    tools: () => [{ name: 'ping_me', description: 'Answers.', inputSchema: { type: 'object', properties: {} } }],
    call: async (name: string) => (name === 'ping_me' ? { content: [{ type: 'text', text: 'pong' }] } : null)
  }

  it('serves a toolset to the holder of its token, until released', async () => {
    const reg = await localMcp.register(set)
    const b = bridge({ CHOO_MCP_SOCKET: reg.socket, CHOO_MCP_TOKEN: reg.token })
    expect((await b.rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo).toMatchObject({ name: 'choo', version: '9.9.9' })
    expect((await b.rpc('tools/list')).result.tools.map((t: { name: string }) => t.name)).toEqual(['ping_me'])
    expect((await b.rpc('tools/call', { name: 'ping_me', arguments: {} })).result.content[0].text).toBe('pong')
    reg.release()
    expect(await b.exited).toBe(0)
  })

  it('closes a connection with a wrong token', async () => {
    const reg = await localMcp.register(set)
    const b = bridge({ CHOO_MCP_SOCKET: reg.socket, CHOO_MCP_TOKEN: 'nope' })
    expect(await b.exited).toBe(0)
    reg.release()
  })

  it('gives other apps a token file, kept across restarts and replaced by reset', async () => {
    await localMcp.setOutsideApps(set)
    const first = JSON.parse(readFileSync(localMcp.outsideTokenFile(), 'utf8')) as { token: string; socket: string }
    const b = bridge({ CHOO_MCP_TOKEN_FILE: localMcp.outsideTokenFile() })
    expect((await b.rpc('tools/call', { name: 'ping_me', arguments: {} })).result.content[0].text).toBe('pong')
    await localMcp.setOutsideApps(set)
    expect(JSON.parse(readFileSync(localMcp.outsideTokenFile(), 'utf8')).token).toBe(first.token)
    await localMcp.setOutsideApps(set, { reset: true })
    expect(await b.exited).toBe(0)
    expect(JSON.parse(readFileSync(localMcp.outsideTokenFile(), 'utf8')).token).not.toBe(first.token)
    await localMcp.setOutsideApps(null)
    expect(() => readFileSync(localMcp.outsideTokenFile())).toThrow()
  })
})

describe('tool results Gemini CLI accepts', () => {
  it('gives JSON text that is not an object an object form', async () => {
    const { withStructured } = await import('../src/shared/localMcp')
    expect(withStructured({ content: [{ type: 'text', text: '[]' }] }).structuredContent).toEqual({ result: [] })
    expect(withStructured({ content: [{ type: 'text', text: '{"a":1}' }] }).structuredContent).toBeUndefined()
    expect(withStructured({ content: [{ type: 'text', text: 'plain words' }] }).structuredContent).toBeUndefined()
    expect(withStructured({ content: [{ type: 'text', text: '[1]' }], isError: true }).structuredContent).toBeUndefined()
  })
})

describe('CLAUDE.md for Gemini and Codex workspaces', () => {
  it('passes on CLAUDE.md and .claude/CLAUDE.md, or nothing', async () => {
    const { claudeInstructions } = await import('../src/shared/workerInstructions')
    const files: Record<string, string> = { '/r/CLAUDE.md': 'Use tabs.', '/r/.claude/CLAUDE.md': 'Run the tests.' }
    const t = claudeInstructions('/r/', (p) => files[p] ?? null)
    expect(t).toContain('<project-instructions file="CLAUDE.md">\nUse tabs.')
    expect(t).toContain('file=".claude/CLAUDE.md"')
    expect(claudeInstructions('/other', () => null)).toBe('')
    expect(claudeInstructions('/r', () => 'x'.repeat(30_000))).toContain('[cut:')
  })
})

describe('HTTP endpoint for other apps', () => {
  afterAll(() => localMcp.stop())
  const set = {
    name: 'choo-choo',
    tools: () => [],
    call: async (name: string) => (name === 'ping_me' ? { content: [{ type: 'text', text: 'pong' }] } : null)
  }

  it('checks Host, Origin and the token', () => {
    expect(localMcp.httpAllowed({ host: '127.0.0.1:5000', authorization: 'Bearer abc' }, 5000, 'abc')).toBe('ok')
    expect(localMcp.httpAllowed({ host: 'localhost:5000', authorization: 'bearer abc' }, 5000, 'abc')).toBe('ok')
    expect(localMcp.httpAllowed({ host: 'evil.example:5000', authorization: 'Bearer abc' }, 5000, 'abc')).toBe('forbidden')
    expect(localMcp.httpAllowed({ host: '127.0.0.1:5000', origin: 'https://evil.example', authorization: 'Bearer abc' }, 5000, 'abc')).toBe('forbidden')
    expect(localMcp.httpAllowed({ host: '127.0.0.1:5000', authorization: 'Bearer nope' }, 5000, 'abc')).toBe('unauthorized')
    expect(localMcp.httpAllowed({ host: '127.0.0.1:5000' }, 5000, '')).toBe('unauthorized')
  })

  it('answers MCP on 127.0.0.1 with the other-apps token, and stops answering the old token after reset', async () => {
    localMcp.configure({ dir: join(home, 'local-mcp-http'), version: '1', runtime: process.execPath })
    await localMcp.setOutsideApps(set)
    await localMcp.setHttp({ port: 0, label: 'Test Mac' })
    const port = localMcp.httpPortNow()
    const token = localMcp.outsideTokenNow()
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify(body) })
    const init = await (await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).json()
    expect(init.result.instructions).toContain('Test Mac')
    expect((await (await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'ping_me', arguments: {} } })).json()).result.content[0].text).toBe('pong')
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
    expect((await post({ jsonrpc: '2.0', id: 3, method: 'ping' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post({ jsonrpc: '2.0', id: 3, method: 'ping' }, { authorization: 'Bearer wrong' })).status).toBe(401)
    expect((await fetch(`http://127.0.0.1:${port}/mcp`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(405)
    await localMcp.setOutsideApps(set, { reset: true })
    expect((await post({ jsonrpc: '2.0', id: 4, method: 'ping' })).status).toBe(401)
    await localMcp.setOutsideApps(null)
    await localMcp.setHttp(null)
  })
})

describe('bridge launcher', () => {
  it('sets ELECTRON_RUN_AS_NODE itself and quotes paths', () => {
    const sh = localMcp.launcherScript({ runtime: "/Applications/Choo Choo.app/Contents/MacOS/Choo Choo", bridge: "/x/it's/b.cjs", platform: 'darwin' })
    expect(sh).toContain("ELECTRON_RUN_AS_NODE=1 exec '/Applications/Choo Choo.app/Contents/MacOS/Choo Choo' '/x/it'\\''s/b.cjs' \"$@\"")
    expect(localMcp.launcherScript({ runtime: 'C:\\Choo\\Choo Choo.exe', bridge: 'C:\\b.cjs', platform: 'win32' })).toContain('set ELECTRON_RUN_AS_NODE=1')
  })
})

describe('one writer per checkout', () => {
  const ws = (id: string, path: string): Workspace => ({ id, repoId: 'r1', name: id, branch: 'main', baseRef: 'main', path, title: id, createdAt: 1 }) as Workspace
  const chat = (workspaceId: string, status: Chat['status'], planMode = false) => ({ workspaceId, status, planMode })

  it('finds a running writer in the same folder, not readers or other folders', () => {
    const wss = [ws('a', '/repos/game'), ws('b', '/repos/game/'), ws('c', '/wt/c')]
    expect(lock.writerIn('/repos/game', wss, [chat('a', 'idle'), chat('c', 'running')])).toBeUndefined()
    expect(lock.writerIn('/repos/game', wss, [chat('b', 'running', true)])).toBeUndefined()
    expect(lock.writerIn('/repos/game', wss, [chat('b', 'running')])?.id).toBe('b')
    expect(lock.writerIn('/repos/game', wss, [chat('b', 'running')], 'b')).toBeUndefined()
    expect(lock.busyReason(undefined, 'game')).toBeNull()
    expect(lock.busyReason({ id: 'b', title: 'Fix jump' }, 'game')).toMatch(/Fix jump \(b\) is editing game right now/)
  })

  it('treats a folder another agent was started with as taken', () => {
    const wss = [ws('a', '/wt/a'), ws('b', '/wt/b')]
    const chats = [{ ...chat('a', 'running'), additionalDirectories: ['/shared/plugins/'] }]
    expect(lock.writerIn('/shared/plugins', wss, chats)?.id).toBe('a')
    expect(lock.firstBusy([{ path: '/repos/game', name: 'game' }, { path: '/shared/plugins', name: 'plugins' }], wss, chats)).toMatch(/a \(a\) is editing plugins/)
    expect(lock.firstBusy([{ path: '/shared/plugins', name: 'plugins' }], wss, chats, 'a')).toBeNull()
  })

  it('gives a project its extra folders: readable by the project chat, editable by a workspace started with one, one writer at a time', async () => {
    const shared = mkdtempSync(join(tmpdir(), 'plugins-'))
    store.load()
    const s = store.get()
    s.workspaces.splice(0)
    s.chats.splice(0)
    const project = orch.groupScope({ id: 'g1', name: 'Demo game', repoIds: ['r1'], createdAt: 1, folders: [shared, '/no/such/folder'] }, [{ id: 'r1', name: 'game', path: '/repos/game', defaultBranch: 'main' }])
    expect(project.folders).toEqual([shared])
    const got: string[][] = []
    let n = 0
    const host = {
      pendingChatIds: () => new Set(),
      createWorkspace: async (_r: string, _s: unknown, folders: string[]) => {
        got.push(folders)
        const w = ws(`n${++n}`, `/wt/n${n}`)
        const c = { id: `nc${n}`, workspaceId: w.id, status: 'idle', model: 'opus', additionalDirectories: folders } as Chat
        store.get().workspaces.push(w)
        store.get().chats.push(c)
        return { workspace: w, chat: c }
      },
      sendToChat: (c: Chat) => (c.status = 'running')
    }
    const o = orch.queryOptions(g.captureSdk(sdk), project, host as never) as { mcpServers: Record<string, unknown>; systemPrompt: { append: string }; readDirs: string[] }
    expect(o.readDirs).toEqual(['/repos/game', shared])
    expect(o.systemPrompt.append).toContain(`at ${shared}`)
    const server = o.mcpServers.choo
    if (!g.isCaptured(server)) throw new Error('not captured')
    const call = async (name: string, a: unknown) => (await server.tools.find((t) => t.name === name)!.handler(a as never, {})).content[0].text!
    const name = shared.split(/[\\/]/).pop()!
    expect(await call('start_workspace', { task: 'Fix the plugin', repo: 'game', folders: [name] })).toContain('running')
    expect(got[0]).toEqual([shared])
    expect(await call('start_workspace', { task: 'Also the plugin', repo: 'game', folders: [name] })).toMatch(/is editing/)
    expect(await call('start_workspace', { task: 'Only the game', repo: 'game' })).toContain('running')
    await expect(call('start_workspace', { task: 'x', repo: 'game', folders: ['nope'] })).rejects.toThrow(/No folder nope/)
  })

  it('sees git repos inside a project folder, and keeps a folder and a repo inside it to one writer', async () => {
    const { mkdirSync } = await import('node:fs')
    const shared = mkdtempSync(join(tmpdir(), 'shared-'))
    for (const r of ['Plugins/One', 'Plugins/Two']) mkdirSync(join(shared, r, '.git'), { recursive: true })
    mkdirSync(join(shared, 'Plugins/One/node_modules/x/.git'), { recursive: true })
    expect(orch.gitReposIn(shared).sort()).toEqual(['Plugins/One', 'Plugins/Two'])
    const t = lock.workerTask('Fix it', { folders: [{ path: shared, repos: ['Plugins/One'] }] })
    expect(t).toContain('separate git repos (Plugins/One)')
    const wss = [ws('a', '/wt/a'), ws('p', join(shared, 'Plugins/One'))]
    const holding = [{ ...chat('a', 'running'), additionalDirectories: [shared] }]
    expect(lock.writerIn(join(shared, 'Plugins/One'), wss, holding)?.id).toBe('a')
    expect(lock.writerIn(shared, wss, [chat('p', 'running')])).toBeUndefined()
    expect(lock.writerIn(shared, wss, [chat('p', 'running')], undefined, true)?.id).toBe('p')
  })

  it('adds the scope and commit rule to the task', () => {
    expect(lock.workerTask('Do it', {})).toBe('Do it')
    const t = lock.workerTask('Do it', { scope: 'Source/Player only', commit: 'leave' })
    expect(t).toContain('Scope: Source/Player only')
    expect(t).toContain('Do not commit')
    expect(lock.workerTask('Do it', { commit: 'worker' })).toContain('commit it with a clear message and push')
  })

  it('refuses a second writer through start_workspace and message_workspace', async () => {
    store.load()
    const s = store.get()
    s.workspaces.push(ws('w1', '/repos/game'), ws('w2', '/repos/game'))
    s.chats.push({ id: 'c1', workspaceId: 'w1', status: 'running', model: 'opus' } as Chat, { id: 'c2', workspaceId: 'w2', status: 'idle', model: 'opus' } as Chat)
    let created = 0
    const { server } = captured({ createWorkspace: async () => (created++, {}) })
    const call = async (name: string, a: unknown) => (await server.tools.find((t) => t.name === name)!.handler(a as never, {})).content[0].text!
    expect(await call('start_workspace', { task: 'Add a jump' })).toMatch(/w1 \(w1\) is editing game right now/)
    expect(created).toBe(0)
    expect(await call('message_workspace', { workspace_id: 'w2', message: 'go' })).toMatch(/is editing game right now/)
    const list = JSON.parse(await call('list_workspaces', {})) as { id: string; checkout?: string }[]
    expect(list.find((x) => x.id === 'w1')?.checkout).toMatch(/shared/)
  })
})
