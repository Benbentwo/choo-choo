/**
 * Checks that only mean something on a real Windows machine: PowerShell's process list, taskkill,
 * Git Bash and cmd.exe quoting. They run in the Windows CI job and are skipped everywhere else.
 */
import { describe, it, expect } from 'vitest'
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { descendantsOf, killTree, listProcesses } from '../src/main/processTree'
import { findGitBash, findOnPath, interactiveShell, scriptEnv, scriptShell, spawnPlan } from '../src/main/shell'
import { isInside } from '../src/main/paths'

const run = promisify(execFile)
const win = process.platform === 'win32'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe.runIf(win)('on Windows', () => {
  it('lists processes with their parents and command lines', async () => {
    const list = await listProcesses()
    const me = list.find((p) => p.pid === process.pid)
    expect(list.length).toBeGreaterThan(10)
    expect(me?.command.toLowerCase()).toContain('node')
  }, 30_000)

  it('killTree ends a process and everything it started', async () => {
    // cmd.exe starts node, as an npm .cmd shim does.
    const dir = mkdtempSync(join(tmpdir(), 'choo-tree-'))
    writeFileSync(join(dir, 'stay.js'), 'setInterval(() => {}, 1000)')
    const parent = spawn('cmd.exe', ['/d', '/c', 'node', 'stay.js'], { cwd: dir, stdio: 'ignore', windowsHide: true })
    const pid = parent.pid!
    let tree: { pid: number; command: string }[] = []
    for (let i = 0; i < 40 && tree.length < 2; i++) {
      await sleep(250)
      const list = await listProcesses()
      const below = descendantsOf(list, pid)
      const me = list.find((p) => p.pid === pid)
      tree = me && below.length ? [me, ...below] : []
    }
    expect(tree.length).toBeGreaterThan(1)
    expect(await killTree(pid)).toBeGreaterThan(1)
    // Windows hands a freed pid to a new process within seconds on a busy runner, so a pid only counts
    // as left over while it still runs the same command (as killLeftovers checks).
    const left = async () => {
      const now = new Map((await listProcesses()).map((p) => [p.pid, p.command]))
      return tree.filter((p) => now.get(p.pid) === p.command).map((p) => p.pid)
    }
    let still = await left()
    for (let i = 0; i < 40 && still.length; i++) {
      await sleep(250)
      still = await left()
    }
    expect(still).toEqual([])
  }, 60_000)

  it('finds Git Bash and runs a repo script in the workspace folder', async () => {
    expect(findGitBash()).not.toBeNull()
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'choo-script-')))
    writeFileSync(join(dir, 'marker.txt'), 'x')
    const sh = scriptShell('test -f marker.txt && echo "found $CHOO_WORKSPACE_NAME"')
    const { stdout } = await run(sh.file, sh.args, { cwd: dir, env: { ...process.env, ...scriptEnv(), CHOO_WORKSPACE_NAME: 'lisbon' } })
    expect(stdout.trim()).toBe('found lisbon')
  }, 60_000)

  it('starts the terminal tab shell', async () => {
    const sh = interactiveShell()
    const { stdout } = await run(sh.file, [...sh.args, '-NoProfile', '-Command', 'Write-Output ("ok-" + (1 + 1))'])
    expect(stdout.trim()).toBe('ok-2')
  }, 60_000)

  it('passes arguments through an npm-style .cmd shim unchanged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'choo shim '))
    writeFileSync(join(dir, 'echoargs.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    // The same shape as the shims npm writes.
    writeFileSync(join(dir, 'echoargs.cmd'), '@ECHO off\r\nnode "%~dp0\\echoargs.js" %*\r\n')
    const args = ['plain', 'two words', 'a&b', '"quoted"', '100%', 'C:\\dir\\', 'caret^', '(paren)', 'bang!', 'pipe|x', '<angle>', "it's", '--flag=a b']
    const env = { ...process.env, PATH: `${dir};${process.env.PATH ?? process.env.Path ?? ''}` }
    const plan = spawnPlan('echoargs', args, { env })
    expect(plan.shell).toBe(true)
    const { stdout } = await run(plan.file, plan.args, { shell: plan.shell, env })
    expect(JSON.parse(stdout)).toEqual(args)
  }, 60_000)

  it('finds git and gh the way the missing-tools card does', () => {
    // Both are on GitHub's Windows runners.
    expect(findOnPath('git')).toMatch(/git\.exe$/i)
    expect(findOnPath('gh')).toMatch(/gh\.exe$/i)
  })

  it('treats paths as inside whatever their case or slashes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'choo-inside-'))
    expect(isInside(dir.toUpperCase(), join(dir, 'a', 'b.txt').replace(/\\/g, '/'))).toBe(true)
    expect(isInside(dir, join(dir, '..', 'elsewhere'))).toBe(false)
  })
})

describe.runIf(!win)('off Windows', () => {
  it('adds nothing to script environments', () => {
    expect(scriptEnv()).toEqual({})
    expect(scriptEnv('win32')).toEqual({ CHERE_INVOKING: '1' })
  })
})
