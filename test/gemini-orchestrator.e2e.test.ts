/**
 * Real Gemini CLI against Choo Choo's local tool server, with a stand-in Gemini API on localhost
 * (GOOGLE_GEMINI_BASE_URL) that asks for one Choo Choo tool and then answers. Skipped unless
 * CHOO_GEMINI_CLI points at a gemini binary, for example after `npm i -g @google/gemini-cli`:
 *   CHOO_GEMINI_CLI=$(which gemini) npx vitest run test/gemini-orchestrator.e2e.test.ts
 */
import { describe, it, expect, vi, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { createServer, type IncomingMessage } from 'node:http'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const home = mkdtempSync(join(tmpdir(), 'choo-gemini-e2e-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
const localMcp = await import('../src/main/localMcp')
const g = await import('../src/shared/geminiOrchestrator')

const cli = process.env.CHOO_GEMINI_CLI

const body = (req: IncomingMessage) =>
  new Promise<string>((r) => {
    let s = ''
    req.on('data', (d) => (s += d))
    req.on('end', () => r(s))
  })

describe.skipIf(!cli)('Gemini CLI as orchestrator', () => {
  afterAll(() => localMcp.stop())

  it('sees the Choo Choo tools, not the write tools, and calls one through the bridge', async () => {
    const seenTools: string[][] = []
    let turn = 0
    const api = createServer(async (req, res) => {
      const json = JSON.parse((await body(req)) || '{}') as { tools?: { functionDeclarations?: { name: string }[] }[] }
      const names = (json.tools ?? []).flatMap((t) => t.functionDeclarations ?? []).map((f) => f.name)
      const stream = (req.url ?? '').includes('streamGenerateContent')
      if (!stream) {
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: '{}' }] }, finishReason: 'STOP' }] }))
      }
      seenTools.push(names)
      turn++
      const part = turn === 1 ? { functionCall: { name: 'mcp_choo_list_workspaces', args: {} } } : { text: 'Nothing is running.' }
      res.setHeader('content-type', 'text/event-stream')
      res.end(
        `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [part] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } })}\n\n`
      )
    })
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r))
    const port = (api.address() as AddressInfo).port

    localMcp.configure({ dir: join(home, 'mcp'), version: '1', runtime: process.execPath })
    const calls: string[] = []
    const reg = await localMcp.register({
      name: 'choo',
      tools: () => [{ name: 'list_workspaces', description: 'List workspaces.', inputSchema: { type: 'object', properties: {} } }],
      call: async (name) => (calls.push(name), { content: [{ type: 'text', text: '[]' }] })
    })
    // The person's own settings: an API key sign-in (a base URL alone would pick the gateway sign-in).
    mkdirSync(join(home, '.gemini'), { recursive: true })
    writeFileSync(join(home, '.gemini', 'settings.json'), JSON.stringify({ security: { auth: { selectedType: 'gemini-api-key' } } }))
    const cwd = join(home, 'chat')
    mkdirSync(join(cwd, '.gemini'), { recursive: true })
    const server = { alias: 'choo', command: reg.launcher, args: [], env: { CHOO_MCP_SOCKET: reg.socket, CHOO_MCP_TOKEN: reg.token }, timeoutMs: 60_000 }
    writeFileSync(join(cwd, '.gemini', 'settings.json'), JSON.stringify(g.geminiOrchestratorSettings([server])))
    writeFileSync(join(cwd, 'policy.toml'), g.geminiOrchestratorPolicy())

    const out = await new Promise<string>((resolve) =>
      execFile(
        cli!,
        ['--output-format', 'stream-json', '--approval-mode', 'yolo', '-m', 'gemini-2.5-pro', '--policy', join(cwd, 'policy.toml'), '-p', 'What is running?'],
        {
          cwd,
          timeout: 90_000,
          env: {
            ...process.env,
            HOME: home,
            GEMINI_API_KEY: 'test',
            GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${port}`,
            NO_PROXY: '127.0.0.1,localhost',
            no_proxy: '127.0.0.1,localhost',
            GEMINI_CLI_TRUST_WORKSPACE: 'true'
          }
        },
        (_e, stdout, stderr) => resolve(`${stdout}\n${stderr}`)
      )
    )
    api.close()
    reg.release()
    expect(seenTools.length, out).toBeGreaterThan(0)
    expect(seenTools[0]).toContain('mcp_choo_list_workspaces')
    for (const t of g.GEMINI_WRITE_TOOLS) expect(seenTools[0]).not.toContain(t)
    expect(seenTools[0]).toContain('read_file')
    expect(calls).toEqual(['list_workspaces'])
    expect(out).toContain('Nothing is running.')
  }, 120_000)
})
