import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  BRIDGE_SCRIPT,
  DUET_PREFIX,
  dispatcherArgs,
  dispatcherEnv,
  dispatcherSettings,
  handleRpc,
  launchKey,
  lineReader,
  mcpConfig,
  normalizeDuet,
  repoAllowed,
  restartDelay,
  sameSecret,
  TOOLS,
  type DuetHost,
  type DuetOverview,
  lastWords,
  signedOut
} from '../src/shared/duet'

const ov: DuetOverview = {
  projects: [{ id: 'g1', name: 'Launch v2 onboarding', repos: ['app'], threads: [{ id: 't1', title: 'Signup flow', status: 'idle' }] }],
  repos: [
    { id: 'r1', name: 'app' },
    { id: 'r2', name: 'docs' }
  ],
  workspaces: [{ id: 'w1', title: 'Fix login', repo: 'app', branch: 'me/oslo', status: 'idle' }]
}

function fakeHost(over: Partial<DuetHost> = {}) {
  const calls: unknown[][] = []
  const host: DuetHost = {
    settings: () => normalizeDuet({ enabled: true }),
    overview: () => ov,
    approve: vi.fn(async () => true),
    sendToProject: async (...a) => (calls.push(['project', ...a]), 'sent'),
    sendToThread: async (...a) => (calls.push(['thread', ...a]), 'sent'),
    startWorkspace: async (...a) => (calls.push(['start', ...a]), { id: 'w2', title: 'New', repo: 'app', branch: 'b', status: 'running' }),
    messageWorkspace: async (...a) => (calls.push(['message', ...a]), 'sent'),
    read: (id) => (id === 'w1' ? 'transcript' : undefined),
    ...over
  }
  return { host, calls }
}

const call = (host: DuetHost, name: string, args: Record<string, unknown>) =>
  handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, host, '1.0.0') as Promise<{ result: { content: { text: string }[]; isError?: boolean } }>

describe('duet settings', () => {
  it('fills defaults: off, plan first, no approvals, every repo', () => {
    expect(normalizeDuet(undefined)).toEqual({
      enabled: false,
      scope: 'all',
      repoIds: [],
      owners: [],
      planFirst: true,
      askFirst: false,
      autoMode: true,
      model: 'sonnet',
      effort: 'low',
      outsideApps: false,
      outsideHttp: false,
      outsideHttpPort: 47790,
      machineLabel: ''
    })
    expect(normalizeDuet({ model: 'codex' as never, effort: 'huge' as never, autoMode: false })).toMatchObject({ model: 'sonnet', effort: 'low', autoMode: false })
    expect(normalizeDuet({ model: 'haiku', effort: 'max' })).toMatchObject({ model: 'haiku', effort: 'max' })
    expect(normalizeDuet({ repoIds: ['a', 'a', 3 as unknown as string] }).repoIds).toEqual(['a'])
  })
  it('allows every repo, or the picked repos and every repo of a picked owner', () => {
    const r = { id: 'x', githubOwner: 'Acme' }
    expect(repoAllowed(normalizeDuet({ scope: 'all' }), r)).toBe(true)
    expect(repoAllowed(normalizeDuet({ scope: 'picked' }), r)).toBe(false)
    expect(repoAllowed(normalizeDuet({ scope: 'picked', repoIds: ['x'] }), r)).toBe(true)
    expect(repoAllowed(normalizeDuet({ scope: 'picked', owners: ['acme'] }), r)).toBe(true)
    expect(repoAllowed(normalizeDuet({ scope: 'picked', owners: ['acme'] }), { id: 'y' })).toBe(false)
    expect(repoAllowed(normalizeDuet({}), undefined)).toBe(false)
  })
})

describe('dispatcher files', () => {
  it('approves only the choo-choo server and denies shell, edits and web', () => {
    const s = dispatcherSettings()
    expect(s.enabledMcpjsonServers).toEqual(['choo-choo'])
    expect(s.permissions.allow).toEqual(TOOLS.map((t) => `mcp__choo-choo__${t.name}`))
    expect(s.permissions.deny).toEqual(expect.arrayContaining(['Bash', 'Edit', 'Write', 'Read', 'Glob', 'Grep', 'WebFetch', 'Agent']))
  })
  const mode = (a: string[]) => a[a.indexOf('--permission-mode') + 1]
  it('runs Remote Control in auto mode by default, so the Claude app can always allow messages', () => {
    const a = dispatcherArgs('/d/settings.json')
    expect(a[0]).toBe('remote-control')
    expect(a.slice(-2)).toEqual(['--settings', '/d/settings.json'])
    expect(mode(a)).toBe('auto')
    expect(dispatcherSettings().permissions.defaultMode).toBe('auto')
  })
  it('falls back to dontAsk when auto mode is off', () => {
    const d = normalizeDuet({ autoMode: false })
    expect(mode(dispatcherArgs('/d/settings.json', d))).toBe('dontAsk')
    expect(dispatcherSettings(d).permissions.defaultMode).toBe('dontAsk')
  })
  it('starts on a light model at low thinking, and on the picked one', () => {
    expect(dispatcherSettings()).toMatchObject({ model: 'sonnet', effortLevel: 'low' })
    expect(dispatcherEnv()).toEqual({ ANTHROPIC_MODEL: 'sonnet', CLAUDE_CODE_EFFORT_LEVEL: 'low' })
    const d = normalizeDuet({ model: 'haiku', effort: 'max' })
    expect(dispatcherSettings(d).model).toBe('haiku')
    // effortLevel doesn't take max; the environment carries it.
    expect('effortLevel' in dispatcherSettings(d)).toBe(false)
    expect(dispatcherEnv(d).CLAUDE_CODE_EFFORT_LEVEL).toBe('max')
  })
  it('changes its launch key only when mode, model or effort change', () => {
    const d = normalizeDuet({ enabled: true })
    expect(launchKey({ ...d, scope: 'picked' } as typeof d)).toBe(launchKey(d))
    expect(launchKey({ ...d, model: 'haiku' })).not.toBe(launchKey(d))
    expect(launchKey({ ...d, autoMode: false })).not.toBe(launchKey(d))
  })
  it('passes the socket and token to the bridge through env', () => {
    const c = mcpConfig({ node: '/x/node', nodeEnv: { ELECTRON_RUN_AS_NODE: '1' }, bridge: '/d/b.cjs', socket: '/d/s', token: 'tok' })
    expect(c.mcpServers['choo-choo']).toEqual({ command: '/x/node', args: ['/d/b.cjs'], env: { ELECTRON_RUN_AS_NODE: '1', CHOO_DUET_SOCKET: '/d/s', CHOO_DUET_TOKEN: 'tok' } })
  })
})

describe('handleRpc', () => {
  it('initializes and lists tools', async () => {
    const { host } = fakeHost()
    const init = (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, host, '1.2.3')) as { result: { protocolVersion: string } }
    expect(init.result.protocolVersion).toBe('2025-06-18')
    const list = (await handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, host, '1')) as { result: { tools: { name: string }[] } }
    expect(list.result.tools.map((t) => t.name)).toEqual(['overview', 'send_to_project', 'send_to_thread', 'start_workspace', 'message_workspace', 'read'])
    expect(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, host, '1')).toBeNull()
  })

  it('labels everything it sends as from Claude Duet', async () => {
    const { host, calls } = fakeHost()
    await call(host, 'send_to_project', { project: 'launch v2 onboarding', message: 'Ship it' })
    await call(host, 'send_to_thread', { thread_id: 't1', message: 'Status?' })
    await call(host, 'message_workspace', { workspace_id: 'w1', message: 'Add a test' })
    expect(calls).toEqual([
      ['project', 'g1', `${DUET_PREFIX} Ship it`],
      ['thread', 't1', `${DUET_PREFIX} Status?`],
      ['message', 'w1', `${DUET_PREFIX} Add a test`]
    ])
  })

  it('starts workspaces in plan mode by default and needs a repo when there are several', async () => {
    const { host, calls } = fakeHost()
    const r = await call(host, 'start_workspace', { task: 'Fix it' })
    expect(r.result.isError).toBe(true)
    expect(r.result.content[0].text).toMatch(/Say which repo/)
    await call(host, 'start_workspace', { repo: 'docs', task: 'Fix it' })
    expect(calls[0]).toEqual(['start', 'r2', { task: `${DUET_PREFIX} Fix it`, title: undefined, planFirst: true }])
  })

  it('refuses ids outside the allowlist without asking', async () => {
    const approve = vi.fn(async () => true)
    const { host, calls } = fakeHost({ settings: () => normalizeDuet({ enabled: true, askFirst: true }), approve })
    for (const [name, args] of [
      ['send_to_thread', { thread_id: 'nope', message: 'x' }],
      ['message_workspace', { workspace_id: 'nope', message: 'x' }],
      ['send_to_project', { project: 'nope', message: 'x' }],
      ['read', { id: 'nope' }]
    ] as const) {
      const r = await call(host, name, args)
      expect(r.result.isError).toBe(true)
    }
    expect(approve).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('with Ask me first, a declined action does nothing', async () => {
    const approve = vi.fn(async () => false)
    const { host, calls } = fakeHost({ settings: () => normalizeDuet({ enabled: true, askFirst: true }), approve })
    const r = await call(host, 'start_workspace', { repo: 'app', task: 'Do it' })
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ title: 'Claude Duet wants to start a workspace in app' }))
    expect(r.result.isError).toBe(true)
    expect(calls).toEqual([])
    // Reading never asks.
    expect((await call(host, 'read', { id: 'w1' })).result.content[0].text).toBe('transcript')
    expect(approve).toHaveBeenCalledTimes(1)
  })
})

describe('helpers', () => {
  it('reads whole lines across chunks', () => {
    const lines: string[] = []
    const feed = lineReader((l) => lines.push(l))
    feed('{"a":1}\n{"b"')
    feed(':2}\r\n\n')
    expect(lines).toEqual(['{"a":1}', '{"b":2}'])
  })
  it('compares secrets', () => {
    expect(sameSecret('abc', 'abc')).toBe(true)
    expect(sameSecret('abc', 'abd')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
  })
  it('backs off on quick exits, resets after a long run, gives up after five', () => {
    expect(restartDelay(0, 1000)).toEqual({ delay: 6000, failures: 1 })
    expect(restartDelay(3, 1000)).toEqual({ delay: 48000, failures: 4 })
    expect(restartDelay(5, 1000)).toBeNull()
    expect(restartDelay(5, 10 * 60_000)).toEqual({ delay: 3000, failures: 0 })
  })
})

describe('bridge script', () => {
  it.skipIf(process.platform === 'win32')('sends the token, then passes MCP lines both ways', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'duet-'))
    const sock = join(dir, 's.sock')
    const bridge = join(dir, 'bridge.cjs')
    writeFileSync(bridge, BRIDGE_SCRIPT)
    const { host } = fakeHost()
    const got: string[] = []
    const server = createServer((c) => {
      c.setEncoding('utf8')
      let authed = false
      c.on(
        'data',
        lineReader((line) => {
          got.push(line)
          const msg = JSON.parse(line)
          if (!authed) {
            authed = sameSecret(msg.auth, 'tok')
            return
          }
          void handleRpc(msg, host, '1').then((out) => out && c.write(`${JSON.stringify(out)}\n`))
        })
      )
    })
    await new Promise<void>((r) => server.listen(sock, r))
    const child = spawn(process.execPath, [bridge], { env: { ...process.env, CHOO_DUET_SOCKET: sock, CHOO_DUET_TOKEN: 'tok' } })
    const reply = new Promise<string>((resolve) => child.stdout.on('data', (d) => resolve(String(d))))
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'overview', arguments: {} } })}\n`)
    const out = JSON.parse(await reply)
    expect(JSON.parse(got[0])).toEqual({ auth: 'tok' })
    expect(out.id).toBe(7)
    expect(JSON.parse(out.result.content[0].text).projects[0].name).toBe('Launch v2 onboarding')
    child.kill()
    server.close()
  })
})

describe('why the dispatcher stopped', () => {
  it('takes the last thing Claude Code printed, not our echoed command', () => {
    expect(lastWords('$ claude remote-control --name x\nChecking...\nError: You must be logged in with a claude.ai account\n\n')).toBe('Error: You must be logged in with a claude.ai account')
    expect(lastWords('$ claude remote-control\n')).toBe('')
    expect(lastWords('x'.repeat(500))).toHaveLength(241)
    expect(signedOut('Error: You are not logged in. Run claude auth login')).toBe(true)
    expect(signedOut('Remote Control connected')).toBe(false)
  })
})
