import { describe, it, expect } from 'vitest'
import { agyArgs, agyInstalled, agyMcpConfig, agyOrchestratorSettings, createAgyParser } from '../src/main/antigravity'
import { googleCli } from '../src/main/provider'

describe('Antigravity CLI for Google models', () => {
  it('builds headless arguments: plan reads only, workspaces edit, orchestrators follow their settings', () => {
    expect(agyArgs({ model: 'gemini-4-neon', prompt: 'hi' })).toEqual(['--output-format', 'stream-json', '--model', 'gemini-4-neon', '--mode', 'accept-edits', '--dangerously-skip-permissions', '-p', 'hi'])
    expect(agyArgs({ readOnly: true, prompt: 'x' })).toContain('plan')
    expect(agyArgs({ permission: 'edits', prompt: 'x' })).not.toContain('--dangerously-skip-permissions')
    const o = agyArgs({ settings: { a: 1 }, additionalDirectories: ['/r/a', '/r/b'], conversationId: 'c1', prompt: 'x' })
    expect(o).not.toContain('--dangerously-skip-permissions')
    expect(o).not.toContain('--mode')
    expect(o.join(' ')).toContain('--add-dir /r/a --add-dir /r/b --settings {"a":1} --conversation c1')
  })

  it('denies writes and shell in orchestrator chats, allows only its own MCP servers, trusts its own folder', () => {
    const s = agyOrchestratorSettings({ dir: '/data/agy/chat1', servers: ['choo'] }) as { permissions: { allow: string[]; deny: string[] }; trustedWorkspaces: string[]; agentMode: string }
    expect(s.permissions.allow[0]).toBe('mcp(choo/*)')
    expect(s.permissions.allow).toContain('command(git log)')
    expect(s.permissions.allow.some((r) => /commit|push|checkout|reset|-C/.test(r))).toBe(false)
    expect(s.permissions.deny).toContain('write_file(*)')
    expect(s.trustedWorkspaces).toEqual(['/data/agy/chat1'])
    expect(s.agentMode).toBe('default')
    expect(agyMcpConfig([{ name: 'choo', command: '/l/choo-bridge', args: [], env: { A: '1' }, timeoutMs: 62_000 }])).toEqual({ mcpServers: { choo: { command: '/l/choo-bridge', args: [], env: { A: '1' }, timeoutSeconds: 62 } } })
  })

  it('reads the stream: conversation id, streamed text, tool steps, result and errors', () => {
    let n = 0
    const p = createAgyParser(() => `id${++n}`)
    expect(p.feed({ event: 'init', conversation_id: 'c9', init: { model: 'gemini-4-neon' } })).toMatchObject({ sessionId: 'c9', model: 'gemini-4-neon' })
    expect(p.feed({ event: 'step_update', step_update: { step_index: 0, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'Hel' } }).items[0]).toMatchObject({ kind: 'assistant', text: 'Hel', streaming: true })
    const tool = p.feed({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'ls' }, output: 'a.txt' } } }).items
    expect(tool[0]).toMatchObject({ kind: 'assistant', text: 'Hel', streaming: false })
    expect(tool[1]).toMatchObject({ kind: 'tool', name: 'Bash', input: { command: 'ls' }, result: 'a.txt', isError: false })
    const r = p.feed({ event: 'result', result: { status: 'SUCCESS', duration_seconds: 2, usage: { input_tokens: 3, output_tokens: 4 } } })
    expect(r.result).toMatchObject({ ok: true, durationMs: 2000, usage: { input_tokens: 3, output_tokens: 4 }, model: 'gemini-4-neon' })
    const bad = createAgyParser().feed({ event: 'result', result: { status: 'ERROR', error: 'invalid model selection' } })
    expect(bad.result?.ok).toBe(false)
    expect(bad.items[0]).toMatchObject({ kind: 'error', text: 'invalid model selection' })
  })

  it('picks agy when installed, Gemini CLI with an API key or without agy', () => {
    expect(googleCli({}, () => true)).toBe('agy')
    expect(googleCli({}, () => false)).toBe('gemini')
    expect(googleCli({ GEMINI_API_KEY: 'k' }, () => true)).toBe('gemini')
    expect(agyInstalled({ PATH: '/x/bin' }, (p) => p === '/x/bin/agy', 'darwin')).toBe(true)
    expect(agyInstalled({ PATH: 'C:\\agy' }, (p) => p === 'C:\\agy\\agy.exe', 'win32')).toBe(true)
    expect(agyInstalled({ PATH: '/nope' }, () => false, 'linux')).toBe(false)
  })
})
