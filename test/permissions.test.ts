import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
const { needsApproval } = await import('../src/main/agent')

describe('needsApproval', () => {
  it('never asks with full access', () => {
    expect(needsApproval('full', [], 'Bash')).toBe(false)
    expect(needsApproval(undefined, [], 'Write')).toBe(false)
  })
  it('skips read-only tools and always-allowed tools', () => {
    expect(needsApproval('ask', [], 'Read')).toBe(false)
    expect(needsApproval('ask', ['Bash'], 'Bash')).toBe(false)
    expect(needsApproval('ask', [], 'Bash')).toBe(true)
  })
  it('auto-accepts edits but not commands in edits mode', () => {
    expect(needsApproval('edits', [], 'Edit')).toBe(false)
    expect(needsApproval('edits', [], 'Bash')).toBe(true)
    expect(needsApproval('ask', [], 'Edit')).toBe(true)
  })
})

const { authHint } = await import('../src/main/agent')
const { installedExecutable } = await import('../src/main/claudeBinary')

describe('authHint', () => {
  it('explains how to sign in when Claude Code is logged out', () => {
    expect(authHint('Not logged in · Please run /login')).toContain('/login')
    expect(authHint('Invalid API key · Fix external API key')).toContain('API key')
    expect(authHint('Something else broke')).toBeNull()
    expect(authHint(undefined)).toBeNull()
  })
})

describe('installedExecutable', () => {
  it('finds claude on PATH', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const dir = mkdtempSync(join(tmpdir(), 'cc-'))
    // Windows looks for claude.exe (the native installer), then an npm claude.cmd shim.
    const name = process.platform === 'win32' ? 'claude.exe' : 'claude'
    writeFileSync(join(dir, name), '')
    expect(installedExecutable(dir, dir)).toBe(join(dir, name))
  })
})

describe('sdkPath', () => {
  it('passes real binaries through and swaps an npm .cmd shim for what it runs', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const { sdkPath, shimTarget } = await import('../src/main/claudeBinary')
    const dir = mkdtempSync(join(tmpdir(), 'cc-shim-'))
    const shim = join(dir, 'claude.cmd')
    writeFileSync(shim, '')
    expect(sdkPath(undefined)).toBeUndefined()
    expect(sdkPath('/usr/local/bin/claude')).toBe('/usr/local/bin/claude')
    // No package next to the shim: fall back to the bundled binary.
    expect(shimTarget(shim)).toBeUndefined()
    expect(sdkPath(shim, () => '/bundled/claude.exe')).toBe('/bundled/claude.exe')
    const pkg = join(dir, 'node_modules', '@anthropic-ai', 'claude-code')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ bin: { claude: 'cli.js' } }))
    writeFileSync(join(pkg, 'cli.js'), '')
    expect(sdkPath(shim, () => '/bundled/claude.exe')).toBe(join(pkg, 'cli.js'))
  })
})
