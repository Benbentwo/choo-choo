import { describe, it, expect } from 'vitest'
import { argvShell, escapeCmdArg, findGitBash, findOnPath, interactiveShell, resolveCommand, scriptShell, spawnPlan } from '../src/main/shell'

const files = (...list: string[]) => {
  const set = new Set(list.map((f) => f.toLowerCase()))
  return (p: string) => set.has(p.toLowerCase())
}

describe('findOnPath', () => {
  it('tries .exe, then .cmd, then .bat on Windows', () => {
    const env = { Path: 'C:\\tools;C:\\Users\\me\\AppData\\Roaming\\npm' }
    const exists = files('C:\\Users\\me\\AppData\\Roaming\\npm\\codex.cmd', 'C:\\tools\\gh.exe')
    expect(findOnPath('codex', { platform: 'win32', env, exists })).toBe('C:\\Users\\me\\AppData\\Roaming\\npm\\codex.cmd')
    expect(findOnPath('gh', { platform: 'win32', env, exists })).toBe('C:\\tools\\gh.exe')
    expect(findOnPath('git', { platform: 'win32', env, exists })).toBeNull()
  })

  it('uses PATH and no extensions elsewhere', () => {
    const exists = files('/usr/bin/git')
    expect(findOnPath('git', { platform: 'linux', env: { PATH: '/bin:/usr/bin' }, exists })).toBe('/usr/bin/git')
  })

  it('takes a full path as given', () => {
    expect(findOnPath('C:\\a\\claude.cmd', { platform: 'win32', env: {}, exists: files('C:\\a\\claude.cmd') })).toBe('C:\\a\\claude.cmd')
  })
})

describe('resolveCommand and spawnPlan', () => {
  const env = { PATH: 'C:\\npm' }
  const exists = files('C:\\npm\\codex.cmd')

  it('runs .cmd shims through the shell on Windows, with escaped arguments', () => {
    expect(resolveCommand('codex', { platform: 'win32', env, exists })).toEqual({ file: 'C:\\npm\\codex.cmd', shell: true })
    const plan = spawnPlan('codex', ['exec', 'a & b'], { platform: 'win32', env, exists })
    expect(plan.shell).toBe(true)
    // Nothing cmd.exe treats as special is left unescaped.
    for (const a of plan.args) expect(a).not.toMatch(/(^|[^^])[&|<>]/)
  })

  it('leaves macOS and Linux alone', () => {
    expect(resolveCommand('codex', { platform: 'darwin' })).toEqual({ file: 'codex', shell: false })
    expect(spawnPlan('codex', ['a & b'], { platform: 'linux' })).toEqual({ file: 'codex', args: ['a & b'], shell: false })
  })
})

describe('escapeCmdArg', () => {
  it('quotes and escapes for cmd.exe', () => {
    expect(escapeCmdArg('plain')).toBe('^"plain^"')
    expect(escapeCmdArg('a b')).toBe('^"a^ b^"')
    expect(escapeCmdArg('say "hi"')).toBe('^"say^ \\^"hi\\^"^"')
    expect(escapeCmdArg('x', true)).toBe('^^^"x^^^"')
  })
})

describe('shells', () => {
  it('keeps the login shell on macOS and Linux', () => {
    expect(interactiveShell({ platform: 'darwin', env: { SHELL: '/bin/zsh' } })).toEqual({ file: '/bin/zsh', args: ['-l'] })
    expect(scriptShell('npm test', { platform: 'linux', env: { SHELL: '/bin/bash' } })).toEqual({ file: '/bin/bash', args: ['-lc', 'npm test'] })
    expect(argvShell(['claude', '--resume', 'a b'], { platform: 'darwin', env: { SHELL: '/bin/zsh' } })).toEqual({ file: '/bin/zsh', args: ['-lc', "claude --resume 'a b'"] })
  })

  it('uses pwsh when present, else Windows PowerShell, for the terminal tab', () => {
    expect(interactiveShell({ platform: 'win32', env: { PATH: 'C:\\pwsh' }, exists: files('C:\\pwsh\\pwsh.exe') }).file).toBe('C:\\pwsh\\pwsh.exe')
    expect(interactiveShell({ platform: 'win32', env: { PATH: '' }, exists: () => false }).file).toBe('powershell.exe')
  })

  it('runs repo scripts through Git Bash on Windows', () => {
    expect(scriptShell('npm test', { platform: 'win32', bash: 'C:\\Program Files\\Git\\bin\\bash.exe' })).toEqual({
      file: 'C:\\Program Files\\Git\\bin\\bash.exe',
      args: ['-lc', 'npm test']
    })
  })

  it('starts an .exe directly from its arguments on Windows', () => {
    expect(argvShell(['C:\\app\\claude.exe', '--resume', 'a b'], { platform: 'win32', exists: files('C:\\app\\claude.exe') })).toEqual({
      file: 'C:\\app\\claude.exe',
      args: ['--resume', 'a b']
    })
  })
})

describe('findGitBash', () => {
  it('prefers bash on PATH, skipping WSL', () => {
    const exists = files('C:\\Windows\\System32\\bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe')
    expect(findGitBash({ env: { PATH: 'C:\\Windows\\System32' }, exists })).toEqual({ path: 'C:\\Program Files\\Git\\bin\\bash.exe', onPath: false })
    expect(findGitBash({ env: { PATH: 'C:\\Git\\usr\\bin' }, exists: files('C:\\Git\\usr\\bin\\bash.exe') })).toEqual({ path: 'C:\\Git\\usr\\bin\\bash.exe', onPath: true })
    expect(findGitBash({ env: { PATH: '' }, exists: () => false })).toBeNull()
  })
})
