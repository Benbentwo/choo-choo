// End-to-end check of a built app on the machine it was built for: the window opens, a workspace is
// created, the setup script runs, the terminal tab answers, an agent replies, and a force stop ends
// the agent's whole process tree. CI runs it on Windows, where none of this can be tried from a Mac
// or a Linux container. No model is called: Claude is the stand-in from scripts/demo/bin.
//
//   node scripts/smoke/run.cjs "dist/win-unpacked/Choo Choo.exe"
//   node scripts/smoke/run.cjs                # the source build (npm run build first)
//
// Needs Playwright on NODE_PATH or installed (`npm i --no-save playwright`); it downloads no browser.
// CHOO_SMOKE_OUT=<dir> keeps a screenshot and the app's output. CHOO_SMOKE_NO_PTY=1 skips the two
// terminal checks, for a container where node-pty isn't built for Electron.
const { _electron } = require('playwright')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const REPO = path.resolve(__dirname, '../..')
const WIN = process.platform === 'win32'
const exe = process.argv[2] ? path.resolve(process.argv[2]) : null
const OUT = process.env.CHOO_SMOKE_OUT ? path.resolve(process.env.CHOO_SMOKE_OUT) : null
const NO_PTY = process.env.CHOO_SMOKE_NO_PTY === '1'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
async function until(what, fn, ms = 60_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      last = await fn()
      if (last) return last
    } catch (e) {
      last = e
    }
    await sleep(300)
  }
  throw new Error(`Timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`)
}
const step = async (name, fn) => {
  process.stdout.write(`- ${name} … `)
  const t = Date.now()
  const r = await fn()
  console.log(`ok (${Date.now() - t}ms)`)
  return r
}

/** A throwaway home, a sample repo with a setup script, and a stand-in Claude installed the npm way. */
function makeWorld() {
  const world = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'choo-smoke-')))
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  const repo = path.join(world, 'sample-app')
  fs.mkdirSync(repo)
  fs.writeFileSync(path.join(repo, 'README.md'), '# Sample app\n')
  fs.writeFileSync(
    path.join(repo, 'choo-choo.json'),
    JSON.stringify({ scripts: { setup: 'echo "setup for $CHOO_WORKSPACE_NAME in $(basename "$PWD")" > setup-marker.txt' } }, null, 2)
  )
  git(repo, 'init', '-b', 'main')
  git(repo, '-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', 'add', '-A')
  git(repo, '-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', 'commit', '-m', 'Initial commit')

  const standIn = fs.readFileSync(path.join(REPO, 'scripts/demo/bin/claude'))
  const bin = path.join(world, 'npm')
  if (WIN) {
    // What `npm i -g @anthropic-ai/claude-code` leaves on Windows: a .cmd shim beside the package.
    const pkg = path.join(bin, 'node_modules', '@anthropic-ai', 'claude-code')
    fs.mkdirSync(pkg, { recursive: true })
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-code', bin: { claude: 'cli.js' } }))
    fs.writeFileSync(path.join(pkg, 'cli.js'), standIn)
    fs.writeFileSync(path.join(bin, 'claude.cmd'), '@ECHO off\r\nnode "%~dp0\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n')
  } else {
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'claude'), standIn, { mode: 0o755 })
  }

  const script = path.join(world, 'script.json')
  fs.writeFileSync(
    script,
    JSON.stringify({
      titles: [{ match: 'smoke', title: 'Smoke test', branch: 'smoke-test' }],
      turns: [
        { match: 'smoke stop', stuck: true, steps: [{ text: 'Starting a command that never ends.' }, { tool: 'Bash', input: { command: 'sleep 6000', description: 'Wait' }, bash: 'exec sleep 6000' }] },
        { match: 'smoke hello', steps: [{ text: 'Smoke reply from the stand-in.' }] }
      ]
    })
  )
  for (const d of ['home', 'data', 'claude', 'workspaces']) fs.mkdirSync(path.join(world, d))
  return { world, repo, bin, script, pidFile: path.join(world, 'pids.txt') }
}

async function main() {
  const w = makeWorld()
  const env = {
    ...process.env,
    HOME: path.join(w.world, 'home'),
    USERPROFILE: path.join(w.world, 'home'),
    XDG_CONFIG_HOME: path.join(w.world, 'config'),
    CLAUDE_CONFIG_DIR: path.join(w.world, 'claude'),
    CHOO_DEMO_SCRIPT: w.script,
    CHOO_DEMO_PIDFILE: w.pidFile,
    CHOO_DEMO_SPEED: '10'
  }
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  env[pathKey] = `${w.bin}${path.delimiter}${env[pathKey] ?? ''}`
  delete env.ANTHROPIC_API_KEY
  delete env.CLAUDE_CODE_OAUTH_TOKEN

  const source = !exe
  const executablePath = exe ?? path.join(REPO, 'node_modules/electron/dist', fs.readFileSync(path.join(REPO, 'node_modules/electron/path.txt'), 'utf8').trim())
  // Its own data folder, so a run never touches (or is blocked by) an installed Choo Choo.
  const args = [...(source ? [REPO] : []), `--user-data-dir=${path.join(w.world, 'data')}`, ...(WIN ? [] : ['--no-sandbox'])]
  console.log(`Launching ${executablePath}`)
  const app = await _electron.launch({ executablePath, args, env, cwd: w.world })
  let log = ''
  app.process().stdout?.on('data', (d) => (log += d))
  app.process().stderr?.on('data', (d) => (log += d))
  const errors = []
  let page
  let failed
  try {
    page = await app.firstWindow()
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.waitForLoadState('domcontentloaded')

    await step('the window shows Home', async () => {
      await page.getByText('Run Claude Code agents in parallel').waitFor({ timeout: 60_000 })
      const platform = await page.evaluate(() => window.api.platform)
      if (platform !== process.platform) throw new Error(`window.api.platform is ${platform}`)
    })

    if (process.platform !== 'darwin') {
      await step('the title bar leaves room for the window buttons', async () => {
        const overlay = await app.evaluate(({ BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows().find((b) => b.isVisible()) ?? BrowserWindow.getAllWindows()[0]
          return { frameless: win.getContentBounds().height === win.getBounds().height, title: win.getTitle() }
        })
        const spacer = await page.evaluate(() => {
          const el = document.querySelector('.drag span[aria-hidden]')
          return el ? el.getBoundingClientRect().width : -1
        })
        if (spacer < 100) throw new Error(`Title bar spacer is ${spacer}px wide (${JSON.stringify(overlay)})`)
      })
    }

    if (WIN) {
      await step('git, Git Bash and gh are found', async () => {
        const missing = await page.evaluate(() => window.api.missingTools())
        if (missing.length) throw new Error(`Reported missing: ${missing.join(', ')}`)
      })
    }

    const { ws, chat } = await step('a workspace is created in a git worktree', async () => {
      await page.evaluate((root) => window.api.saveSettings({ claudeBinary: 'installed', workspacesRoot: root }), path.join(w.world, 'workspaces'))
      const repo = await page.evaluate((p) => window.api.addRepo(p), w.repo)
      const made = await page.evaluate((id) => window.api.createWorkspace(id), repo.id)
      if (!fs.existsSync(path.join(made.workspace.path, 'README.md'))) throw new Error(`No worktree at ${made.workspace.path}`)
      return { ws: made.workspace, chat: made.chat }
    })

    if (!NO_PTY) {
      await step('the setup script ran in the workspace', async () => {
        const marker = path.join(ws.path, 'setup-marker.txt')
        try {
          await until('setup-marker.txt', () => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim())
        } catch (e) {
          const out = await page.evaluate((id) => window.api.ptyAttach(id), `${ws.id}:setup`)
          throw new Error(`${e.message}\nSetup terminal:\n${out}`)
        }
        const text = fs.readFileSync(marker, 'utf8').trim()
        if (text !== `setup for ${ws.name} in ${ws.name}`) throw new Error(`Marker says "${text}"`)
      })

      await step('the terminal tab runs a command', async () => {
        await page.evaluate(() => {
          window.smokeOut = ''
          window.api.onPtyData((id, d) => {
            if (id === 'smoke-term') window.smokeOut += d
          })
        })
        await page.evaluate((id) => window.api.ptyCreate('smoke-term', id), ws.id)
        // PowerShell on Windows, the login shell elsewhere: both print smoke-4 without it being typed.
        const line = WIN ? 'Write-Output ("smoke-" + (2 + 2))\r' : 'echo "smoke-$((2 + 2))"\r'
        try {
          await until('the terminal to answer', async () => {
            await page.evaluate((l) => window.api.ptyWrite('smoke-term', l), line)
            await sleep(1500)
            return (await page.evaluate(() => window.smokeOut)).includes('smoke-4')
          })
        } catch (e) {
          throw new Error(`${e.message}\nTerminal:\n${await page.evaluate(() => window.smokeOut)}`)
        }
        await page.evaluate(() => window.api.ptyKill('smoke-term'))
      })
    }

    const items = () => page.evaluate((id) => window.api.getChatItems(id), chat.id)
    const chatNow = async () => (await page.evaluate(() => window.api.getState())).chats.find((c) => c.id === chat.id)

    await step('an agent turn runs and replies', async () => {
      await page.evaluate((id) => window.api.sendMessage(id, 'smoke hello'), chat.id)
      try {
        await until('the reply', async () => JSON.stringify(await items()).includes('Smoke reply from the stand-in.'))
      } catch (e) {
        throw new Error(`${e.message}\nChat: ${JSON.stringify(await items()).slice(0, 2000)}`)
      }
      await until('the turn to end', async () => (await chatNow()).status !== 'running')
    })

    await step('a force stop ends Claude and what it started', async () => {
      await page.evaluate((id) => window.api.sendMessage(id, 'smoke stop'), chat.id)
      const pids = await until('the stand-in to start its command', () => fs.existsSync(w.pidFile) && fs.readFileSync(w.pidFile, 'utf8').trim().split(/\s+/).map(Number))
      if (!pids.every(alive)) throw new Error(`Not running before the stop: ${pids}`)
      // This stand-in ignores a polite stop, so the first Stop leaves it running and the second forces it.
      await page.evaluate((id) => void window.api.stopChat(id), chat.id)
      await sleep(1500)
      await page.evaluate((id) => window.api.stopChat(id, { force: true }), chat.id)
      await until('the processes to end', () => !pids.some(alive), 30_000)
      await until('the chat to stop', async () => (await chatNow()).status !== 'running', 30_000)
    })

    if (errors.length) throw new Error(`The page reported errors:\n${errors.join('\n')}`)
  } catch (e) {
    failed = e
  }
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    if (page) await page.screenshot({ path: path.join(OUT, `smoke-${process.platform}.png`) }).catch(() => {})
    fs.writeFileSync(path.join(OUT, `smoke-${process.platform}.log`), log)
  }
  await Promise.race([app.close().catch(() => {}), sleep(10_000)])
  try {
    app.process().kill()
  } catch {
    /* already gone */
  }
  if (failed) {
    console.log('FAILED')
    console.error(failed.message)
    if (log.trim()) console.error(`App output:\n${log.slice(-4000)}`)
    process.exit(1)
  }
  fs.rmSync(w.world, { recursive: true, force: true, maxRetries: 5 })
  console.log('Smoke test passed.')
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
