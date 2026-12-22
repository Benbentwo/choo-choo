// Records the README GIFs from the real app, driven by Playwright under xvfb, with the stand-in
// Claude in scripts/demo/bin. See docs/demo-gifs.md.
//
//   xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/demo/record.cjs [scene…]
//
// Needs `npm run build` first, Playwright (`npm i -g playwright` or on NODE_PATH) and ffmpeg.
const { _electron } = require('playwright')
const { execFileSync } = require('node:child_process')
const { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')

const REPO = resolve(__dirname, '../..')
const OUT = join(REPO, 'docs/media/gifs')
const WORK = process.env.CHOO_DEMO_DIR || '/tmp/choo-demo'

// macOS ignores the fake HOME for the app's data folder (~/Library/Application Support/Choo Choo), so
// a recording there would add the sample repos to, and change the settings of, the real installed app.
if (process.platform === 'darwin') {
  console.error('Recording is not safe on macOS: the app would use your real Choo Choo data. Record in a Linux container (docs/demo-gifs.md).')
  process.exit(1)
}
const W = 1280
const H = 800

const DEMO_NOW = Date.now()

// Menu items carry role="menuitem" (Menu.tsx), so getByRole('button', …) no longer finds them. Scenes
// click menu items and buttons alike by name, so a button lookup also matches menu items.
let menuItemsPatched = false
function buttonsIncludeMenuItems(page) {
  if (menuItemsPatched) return
  menuItemsPatched = true
  for (const proto of [Object.getPrototypeOf(page), Object.getPrototypeOf(page.locator('body'))]) {
    const getByRole = proto.getByRole
    proto.getByRole = function (role, opts) {
      const found = getByRole.call(this, role, opts)
      return role === 'button' ? found.or(getByRole.call(this, 'menuitem', opts)) : found
    }
  }
}

async function launch(world, script, video, ghData, update, whatsNew) {
  const env = {
    ...process.env,
    HOME: `${world}/home`,
    XDG_CONFIG_HOME: `${world}/config`,
    CLAUDE_CONFIG_DIR: `${world}/claude`,
    PATH: `${__dirname}/bin:${process.env.PATH}`,
    CHOO_DEMO_SCRIPT: script ? join(__dirname, 'scripts', script) : '',
    CHOO_DEMO_GH: ghData ? join(__dirname, 'scripts', ghData) : '',
    // One clock for the whole run: the stand-in gh dates its comments from it (bin/gh).
    CHOO_DEMO_NOW: String(DEMO_NOW),
    // A made-up downloaded update and its release notes (src/main/updater.ts).
    CHOO_DEMO_UPDATE: update ? join(__dirname, 'scripts', update) : '',
    // Show this version's What's new highlights on launch, saving nothing (src/main/whatsNew.ts).
    CHOO_WHATS_NEW: whatsNew ?? '',
    // claude.ai artifact links answer from scripts/demo/artifacts/<id>.html (src/main/artifacts.ts).
    CHOO_DEMO_ARTIFACTS: join(__dirname, 'artifacts')
  }
  delete env.ANTHROPIC_API_KEY
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  const app = await _electron.launch({
    // dist/electron on Linux, dist/Electron.app/Contents/MacOS/Electron on a Mac (electron's own path.txt).
    executablePath: join(REPO, 'node_modules/electron/dist', require('node:fs').readFileSync(join(REPO, 'node_modules/electron/path.txt'), 'utf8').trim()),
    args: [REPO, '--no-sandbox'],
    env,
    cwd: REPO,
    ...(video ? { recordVideo: { dir: video, size: { width: W, height: H } } } : {})
  })
  const page = await app.firstWindow()
  buttonsIncludeMenuItems(page)
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }, [w, h]) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(w, h)
    win.center()
  }, [W, H])
  await page.setViewportSize({ width: W, height: H })
  // Demo owners are made up: draw a plain letter tile instead of fetching a real GitHub avatar.
  await page.route('https://avatars.githubusercontent.com/**', (route) => {
    const owner = new URL(route.request().url()).pathname.slice(1)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" rx="6" fill="#4f7cac"/><text x="20" y="27" font-family="sans-serif" font-size="22" font-weight="600" fill="#fff" text-anchor="middle">${owner[0]?.toUpperCase() ?? '?'}</text></svg>`
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg })
  })
  return { app, page }
}

/** A visible pointer, a click ripple, and no comment or Ask bubble (unless `bubbles`) or sha-dev version. */
async function dress(page, bubbles = false) {
  await page.evaluate((bubbles) => {
    const style = document.createElement('style')
    style.textContent = `
      ${bubbles ? '' : 'button[title^="Comment mode"], button[title^="Ask how something"] { display: none !important; }'}
      #demo-cursor { position: fixed; z-index: 2147483647; pointer-events: none; width: 22px; height: 22px; left: 0; top: 0;
        transform: translate(-3px, -2px); transition: left .02s linear, top .02s linear; }
      .demo-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 28px; height: 28px; margin: -14px 0 0 -14px;
        border-radius: 50%; border: 2px solid rgba(255,255,255,.85); animation: demo-ripple .45s ease-out forwards; }
      @keyframes demo-ripple { from { transform: scale(.3); opacity: 1 } to { transform: scale(1.4); opacity: 0 } }`
    document.head.appendChild(style)
    const c = document.createElement('div')
    c.id = 'demo-cursor'
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 13.8 L10.5 20 L13.2 18.8 L10.3 12.7 L16.5 12.7 Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>'
    c.style.left = '640px'
    c.style.top = '420px'
    document.body.appendChild(c)
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px' }, true)
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div')
      r.className = 'demo-ripple'
      r.style.left = e.clientX + 'px'
      r.style.top = e.clientY + 'px'
      document.body.appendChild(r)
      setTimeout(() => r.remove(), 500)
    }, true)
    // The sidebar footer shows "<sha>-dev" in a source build; a release shows the version.
    const hideDev = () => document.querySelectorAll('aside span').forEach((s) => { if (/-dev$/.test(s.textContent ?? '')) s.textContent = '' })
    hideDev()
    new MutationObserver(hideDev).observe(document.body, { subtree: true, childList: true, characterData: true })
  }, bubbles)
}

function director(app, page) {
  let pos = { x: 640, y: 420 }
  const d = {
    page,
    wait: (ms) => page.waitForTimeout(ms),
    menu: (cmd) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu', c), cmd),
    async moveTo(target, ms = 600) {
      const box = await target.boundingBox()
      if (!box) throw new Error(`not visible: ${target}`)
      const to = { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 }
      const steps = Math.max(8, Math.round(ms / 16))
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        const x = pos.x + (to.x - pos.x) * e
        const y = pos.y + (to.y - pos.y) * e
        await page.mouse.move(x, y)
        // Over a webview (an artifact tab) the page gets no mousemove, so move the drawn pointer by hand.
        if (d.overWebviews) await page.evaluate(([x, y]) => { const c = document.getElementById('demo-cursor'); if (c) (c.style.left = x + 'px'), (c.style.top = y + 'px') }, [x, y])
        await page.waitForTimeout(ms / steps)
      }
      pos = to
    },
    async click(target, ms) {
      await d.moveTo(target, ms)
      await page.waitForTimeout(120)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(200)
    },
    // Press on `from`, carry it to `to` (just below its middle when `below`, dead center when `middle`) and let go: a real HTML5 drag.
    async drag(from, to, { below = false, middle = false, ms = 900 } = {}) {
      await d.moveTo(from)
      await page.waitForTimeout(150)
      await page.mouse.down()
      await page.mouse.move(pos.x, pos.y + 6, { steps: 3 })
      const box = await to.boundingBox()
      if (!box) throw new Error(`not visible: ${to}`)
      const end = middle ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height * (below ? 0.8 : 0.2) }
      const steps = Math.max(8, Math.round(ms / 16))
      const start = { x: pos.x, y: pos.y + 6 }
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        await page.mouse.move(start.x + (end.x - start.x) * e, start.y + (end.y - start.y) * e)
        await page.waitForTimeout(ms / steps)
      }
      await page.waitForTimeout(350)
      await page.mouse.up()
      pos = end
      await page.waitForTimeout(300)
    },
    async type(text, delay = 28) {
      await page.keyboard.type(text, { delay })
    },
    shot: process.env.CHOO_DEMO_SHOTS ? (n) => page.screenshot({ path: `${process.env.CHOO_DEMO_SHOTS}/${n}.png` }) : null,
    side: (text) => page.locator('aside').getByText(text, { exact: true }).first()
  }
  return d
}

/** A fresh demo world with the two sample repos, as a project, and the stand-in Claude selected. */
/**
 * Ties trailhead-web to trailhead/web on "GitHub" so a PR from the PRs page lists opens in it without a clone:
 * its origin becomes the relative path github.com/trailhead/web.git (a link to the local bare origin, ignored
 * by git), and #482's branch pr-482 is pushed there.
 */
function githubWeb(world) {
  const web = join(world, 'home/code/trailhead-web')
  const sh = (...a) => execFileSync('git', a, { cwd: web, stdio: 'ignore' })
  mkdirSync(join(web, 'github.com/trailhead'), { recursive: true })
  symlinkSync(join(world, 'origins/trailhead-web.git'), join(web, 'github.com/trailhead/web.git'))
  appendFileSync(join(web, '.git/info/exclude'), 'github.com/\n')
  sh('remote', 'set-url', 'origin', 'github.com/trailhead/web.git')
  sh('checkout', '-q', '-b', 'pr-482')
  writeFileSync(join(web, 'src/components/TripWeather.tsx'), 'export function TripWeather() {\n  return <p>Sunny, 21°C</p>\n}\n')
  sh('add', '-A')
  sh('-c', 'user.name=Maya Chen', '-c', 'user.email=maya@example.com', 'commit', '-qm', 'Show trip weather on the itinerary')
  sh('push', '-q', 'origin', 'pr-482')
  sh('checkout', '-q', 'main')
  sh('branch', '-q', '-D', 'pr-482')
}

async function freshWorld(name, extra, groups, prep) {
  const world = join(WORK, name)
  execFileSync(join(__dirname, 'setup.sh'), [world], { stdio: 'ignore' })
  // A scene's own changes to the sample repos, made before the app first sees them.
  prep?.(world)
  const { app, page } = await launch(world)
  await page.waitForTimeout(1200)
  await page.evaluate(async ([world, extraSettings, groups]) => {
    const web = await window.api.addRepo(`${world}/home/code/trailhead-web`)
    const api = await window.api.addRepo(`${world}/home/code/trailhead-api`)
    await window.api.saveSettings({ experimentalProjects: true, claudeBinary: 'installed', notifications: false, checkAppUpdates: false, checkClaudeUpdates: false, ...extraSettings })
    await window.api.saveGroup({ name: 'Trip checkout', repoIds: [web.id, api.id], icon: 'rocket' })
    // A scene's extra projects; `repos` names the sample repos by their folder (web, api).
    for (const g of groups) await window.api.saveGroup({ name: g.name, repoIds: g.repos.map((r) => (r === 'web' ? web.id : api.id)), icon: g.icon, color: g.color })
  }, [world, extra ?? {}, groups ?? []])
  await page.waitForTimeout(800)
  await app.close()
  return world
}

function toGif(videoDir, name, { fps = 8, width = 1000, trimStart = 0 } = {}) {
  // Webviews (artifact tabs) get videos of their own; the window's is the longest.
  const webm = readdirSync(videoDir).filter((f) => f.endsWith('.webm')).map((f) => join(videoDir, f)).sort((a, b) => statSync(b).size - statSync(a).size)[0]
  const gif = join(OUT, `${name}.gif`)
  mkdirSync(OUT, { recursive: true })
  const filters = `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(trimStart), '-i', webm, '-vf', filters, '-loop', '0', gif])
  console.log(`${gif}  ${(statSync(gif).size / 1024).toFixed(0)} KB`)
}

async function record(name, { script, gh, update, whatsNew, settings, groups, memory, prep, opts }, scene) {
  // CHOO_DEMO_NO_GIF=1 runs any scene without video, for checking it with CHOO_DEMO_SHOTS.
  if (process.env.CHOO_DEMO_NO_GIF) opts = { ...opts, noGif: true }
  const world = await freshWorld(name, settings, groups, prep)
  // Orchestrator and project memory files, by path under ~/choo-choo/memory (groups/<Project_name>.md).
  for (const [file, text] of Object.entries(memory ?? {})) {
    // Only the owner can read them, and never over a file someone else put there first.
    mkdirSync(dirname(join(world, 'home', 'choo-choo', 'memory', file)), { recursive: true, mode: 0o700 })
    writeFileSync(join(world, 'home', 'choo-choo', 'memory', file), text, { mode: 0o600, flag: 'wx' })
  }
  const video = join(WORK, `${name}-video`)
  rmSync(video, { recursive: true, force: true })
  const t0 = Date.now()
  const { app, page } = await launch(world, script, opts?.noGif ? undefined : video, gh, update, whatsNew)
  await page.waitForTimeout(1500)
  await dress(page, opts?.bubbles)
  // A scene that restarts the app gets `relaunch`, which closes it and opens it again on the same world.
  const ctx = { app, page }
  const relaunch = async () => {
    await ctx.app.close()
    Object.assign(ctx, await launch(world, script, undefined, gh, update, whatsNew))
    await ctx.page.waitForTimeout(1500)
    await dress(ctx.page, opts?.bubbles)
    return director(ctx.app, ctx.page)
  }
  // `d.startGif()` cuts the GIF to start there (a little before), skipping setup the GIF doesn't need to show.
  let cut
  const d = Object.assign(director(app, page), { startGif: () => (cut = Math.max(0, (Date.now() - t0) / 1000 - 1.5)) })
  try {
    await scene(d, relaunch)
  } catch (e) {
    // What the window showed when the scene got stuck.
    if (process.env.CHOO_DEMO_SHOTS) await ctx.page.screenshot({ path: `${process.env.CHOO_DEMO_SHOTS}/${name}-failed.png` }).catch(() => {})
    await ctx.app.close().catch(() => {})
    throw e
  }
  const trimStart = Number(cut ?? opts?.trimStart ?? 0.8)
  await ctx.app.close()
  if (!opts?.noGif) toGif(video, name, { ...opts, trimStart })
}

/** Where the director's pointer rests on a target, for clicks the director has no helper for (a right-click). */
async function center(target) {
  const box = await target.boundingBox()
  if (!box) throw new Error(`not visible: ${target}`)
  return { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 }
}

/** Starts a workspace on trailhead-web from the sidebar + and sends it a message. */
async function startWorkspace(d, text) {
  const plus = d.side('trailhead-web').locator('xpath=ancestor::*[.//button[@title="New workspace"]][1]').locator('button[title="New workspace"]').first()
  await d.moveTo(d.side('trailhead-web'))
  await d.click(plus)
  await d.wait(900)
  await d.click(d.page.getByTestId('new-workspace-input').first())
  await d.type(text, 26)
  await d.page.keyboard.press('Enter')
}

const scenes = {
  // The message box formats Markdown as it's typed: inline code once the closing backtick is in,
  // bold, a list and a code block. The text sent stays plain Markdown.
  // The ❓ Ask bubble answers how the app works from its own docs: a question, then a pointed-at part of the app.
  'ask': () =>
    record('ask', { script: 'ask.json', opts: { bubbles: true } }, async (d) => {
      await d.wait(800)
      const bubble = d.page.getByRole('button', { name: '❓ Ask' })
      await d.click(bubble)
      await d.wait(600)
      await d.type("How do I review a coworker's PR with AI comments?", 30)
      await d.wait(300)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Submit review to GitHub', { exact: false }).first().waitFor({ timeout: 20_000 })
      await d.wait(2600)
      await d.shot?.('1-answer')
      await d.click(d.page.getByRole('button', { name: /Point at something/ }))
      await d.wait(500)
      await d.moveTo(d.side('PRs'), 800)
      await d.wait(700)
      await d.shot?.('2-pointing')
      await d.click(d.side('PRs'), 200)
      await d.wait(700)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Since your review', { exact: false }).first().waitFor({ timeout: 20_000 })
      await d.wait(2800)
      await d.shot?.('3-pointed-answer')
    }),

  'composer-markdown': () =>
    record('composer-markdown', { script: 'workspaces.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a dark mode toggle to the header')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1500)
      d.startGif()
      const box = d.page.getByTestId('composer-input').first()
      await d.click(box)
      await d.type('Rename `getTrips', 70)
      await d.wait(500)
      await d.type('` to `listTrips` and ', 70)
      await d.wait(400)
      await d.type('**keep the old name** as an alias:', 55)
      await d.page.keyboard.press('Shift+Enter')
      await d.type('- update the callers in ', 45)
      await d.type('`src/trips`', 60)
      await d.page.keyboard.press('Shift+Enter')
      await d.type('add a test, like', 45)
      await d.page.keyboard.press('Shift+Enter')
      await d.page.keyboard.press('Backspace')
      await d.page.keyboard.press('Backspace')
      await d.type('```ts', 70)
      await d.page.keyboard.press('Shift+Enter')
      await d.type("expect(listTrips()).toEqual(getTrips())", 30)
      await d.page.keyboard.press('Enter')
      await d.type('```', 90)
      await d.wait(1200)
      await d.shot?.('1-formatted')
      // Click into the inline code: its backticks show again so they can be edited.
      await d.click(box.getByText('listTrips', { exact: true }).first())
      await d.wait(1600)
      await d.shot?.('2-editing-code')
      await d.page.keyboard.press('ControlOrMeta+End')
      await d.wait(900)
      // Sent, it reads the same in the chat; Claude gets the plain Markdown.
      await d.page.keyboard.press('Enter')
      await d.wait(2500)
      await d.shot?.('3-sent')
    }),

  // Any file attaches to a message: non-image files show as chips with their name and go to the agent as paths it reads.
  'file-attachments': () =>
    record('file-attachments', { script: 'file-attachments.json' }, async (d) => {
      // The files are made by setup.sh, on the demo HOME's Desktop.
      const desk = join(WORK, 'file-attachments', 'home', 'Desktop')
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a price table to checkout')
      await d.page.getByText('Send me the spec', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1200)
      d.startGif()
      const attach = d.page.locator('label[title="Attach images or files"]').first()
      await d.click(attach)
      await attach.locator('input[type=file]').setInputFiles(['checkout-spec.md', 'fares.csv', 'old-notes.txt', 'price-table.svg'].map((f) => join(desk, f)))
      await d.wait(1400)
      await d.shot?.('1-chips')
      // The × on a chip takes a file back off.
      await d.click(d.page.locator('span[title$="old-notes.txt"] button[title="Remove file"]').first())
      await d.wait(900)
      const box = d.page.getByTestId('composer-input').first()
      await d.click(box)
      await d.type('Build this from the spec and the sample fares', 40)
      await d.wait(800)
      await d.shot?.('2-typed')
      await d.page.keyboard.press('Enter')
      await d.page.getByText('has the two sample', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(2500)
      await d.shot?.('3-sent')
    }),

  // Checks, no GIF: @mentions, /commands, Enter in a code block, the text sent, ⌘B and undo.
  'composer-checks': () =>
    record('composer-checks', { script: 'workspaces.json', opts: { noGif: true } }, async (d) => {
      const log = (k, v) => console.log(`composer-checks: ${k}: ${JSON.stringify(v)}`)
      // The editor's text, syntax characters included (innerText skips the hidden ones).
      const doc = () => d.page.evaluate(() => document.querySelector('[data-testid="composer-input"]').cmTile.root.view.state.doc.toString())
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a dark mode toggle to the header')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      const box = d.page.getByTestId('composer-input').first()
      await d.click(box)
      await d.type('look at @them', 20)
      await d.wait(800)
      log('mention popup', await d.page.locator('button:has-text("theme.ts")').count())
      await d.page.keyboard.press('Enter')
      await d.wait(300)
      log('after mention', await doc())
      await d.page.keyboard.press('ControlOrMeta+a')
      await d.page.keyboard.press('Backspace')
      await d.type('/', 20)
      await d.wait(800)
      log('command popup rows', await d.page.locator('div.absolute.bottom-full button').count())
      await d.page.keyboard.press('Escape')
      await d.page.keyboard.press('Backspace')
      await d.type('Run `npm test` then:', 20)
      await d.page.keyboard.press('Shift+Enter')
      await d.type('```', 20)
      await d.page.keyboard.press('Enter')
      await d.type('npm test -- --watch', 10)
      await d.page.keyboard.press('Enter')
      await d.type('```', 20)
      log('hint gone after closing fence', await d.page.getByText('Code block · Enter adds a line').count())
      await d.page.keyboard.press('ControlOrMeta+z')
      await d.wait(200)
      log('after undo', await doc())
      await d.page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y')
      log('after redo', await doc())
      await d.page.keyboard.press('Enter')
      await d.wait(1200)
      log('sent bubble', await d.page.locator('text=npm test -- --watch').count())
      log('box after send', await doc())
      await d.type('make this bold', 10)
      await d.page.keyboard.press('Shift+Home')
      await d.page.keyboard.press('ControlOrMeta+b')
      await d.wait(200)
      await d.click(d.page.getByText('Done', { exact: false }).first())
      log('after ⌘B', await doc())
      log('shown blurred', await box.innerText())
      await d.shot?.('checks')
    }),

  // An update has downloaded while a chat runs: What's new shows the release notes, and Restart when
  // idle waits for the chat to finish before restarting.
  'app-updates': () =>
    record('app-updates', { script: 'updates.json', update: 'update-release.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add trip notes to the itinerary page')
      await d.wait(2500)
      await d.moveTo(d.page.getByTestId('update-card'))
      await d.wait(900)
      await d.shot?.('1-update-ready-while-running')
      await d.click(d.page.getByRole('button', { name: 'What’s new' }).first())
      await d.wait(2200)
      await d.shot?.('2-whats-new')
      await d.click(d.page.getByRole('dialog').getByRole('button', { name: 'Close' }))
      await d.wait(500)
      await d.click(d.page.getByTestId('update-card').getByRole('button', { name: 'Restart when idle' }))
      await d.wait(1500)
      await d.shot?.('3-restart-when-idle')
      await d.page.getByTestId('update-card').getByText('Restarting…').first().waitFor({ timeout: 60_000 })
      await d.wait(1500)
      await d.shot?.('4-restarting')
    }),

  // Plan mode: the plan document opens beside the chat, fills in as Claude writes the plan file,
  // takes an edit (saved to the file), shows the edit under Changes, and Approve tells Claude to re-read it.
  'plan-document': () =>
    record('plan-document', { script: 'plan-document.json', opts: { fps: 7 } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add Apple Pay to checkout')
      await d.page.getByText('Want a plan first?', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.menu('toggle-right')
      await d.wait(800)
      d.startGif()
      await d.click(d.page.getByRole('button', { name: 'Plan', exact: true }).last())
      await d.wait(600)
      await d.click(d.page.getByTestId('open-plan-doc'))
      await d.wait(900)
      // Beside the chat, so the plan card and the document show together.
      const planTab = d.page.locator('[data-doc-tab]').last()
      await d.moveTo(planTab)
      await d.page.mouse.click(...Object.values(await center(planTab)), { button: 'right' })
      await d.wait(700)
      await d.click(d.page.getByRole('button', { name: 'Split right', exact: true }).last())
      await d.wait(1000)
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Plan Apple Pay for the cart', 28)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Approve and build').first().waitFor({ timeout: 40_000 })
      await d.wait(1000)
      await d.shot?.('1-plan-written')
      await d.click(d.page.getByRole('button', { name: 'Edit', exact: true }).last())
      await d.wait(700)
      await d.page.keyboard.press('Control+End')
      await d.type('\n- Hide the button when a gift card pays for the whole cart', 22)
      await d.wait(600)
      await d.shot?.('2-editing')
      await d.page.keyboard.press('Control+s')
      await d.wait(1000)
      await d.click(d.page.getByRole('button', { name: 'Changes', exact: true }).last())
      await d.wait(1500)
      await d.shot?.('3-your-edits')
      await d.click(d.page.getByText('Approve and build').first())
      await d.page.getByText('Read your edits', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(1300)
      await d.shot?.('4-approved')
    }),

  // Comment on sections of the plan document (one, then a Shift-picked run), and send them to Claude together.
  'plan-comments': () =>
    record('plan-comments', { script: 'plan-comments.json', opts: { fps: 7 } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add Apple Pay to checkout')
      await d.page.getByText('Want a plan first?', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.menu('toggle-right')
      await d.click(d.page.getByRole('button', { name: 'Plan', exact: true }).last())
      await d.click(d.page.getByTestId('open-plan-doc'))
      await d.wait(700)
      const planTab = d.page.locator('[data-doc-tab]').last()
      await d.page.mouse.click(...Object.values(await center(planTab)), { button: 'right' })
      await d.wait(400)
      await d.click(d.page.getByRole('button', { name: 'Split right', exact: true }).last())
      await d.wait(700)
      await d.click(d.page.getByTestId('composer-input').first())
      await d.page.keyboard.type('Plan Apple Pay for the cart')
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Approve and build').first().waitFor({ timeout: 40_000 })
      await d.wait(800)
      const block = (text) => d.page.locator('.group\\/block').filter({ hasText: text }).last().locator('button').first()
      d.startGif()
      await d.wait(500)
      // One section: hover shows + Comment.
      await d.moveTo(block('with and without'), 700)
      await d.wait(500)
      await d.click(block('with and without'))
      await d.wait(300)
      await d.type('Add a test for a declined payment', 26)
      await d.wait(300)
      await d.page.keyboard.press('Control+Enter')
      await d.wait(800)
      await d.shot?.('1-one-comment')
      // A run of sections: click the heading, Shift-click the list.
      await d.click(block('Steps'))
      await d.page.keyboard.down('Shift')
      await d.click(block('canMakePayments'))
      await d.page.keyboard.up('Shift')
      await d.wait(300)
      await d.type('Put the button behind a feature flag first', 26)
      await d.wait(300)
      await d.page.keyboard.press('Control+Enter')
      await d.wait(900)
      await d.shot?.('2-two-comments')
      await d.click(d.page.getByRole('button', { name: /^Send 2 comments to Claude/ }))
      await d.page.getByText('feature flag, off by default', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1800)
      await d.shot?.('3-revised')
    }),

  // Undo a split: Unsplit on a split pane's tabs puts the tabs back in one group, and Unsplit above split
  // panes keeps the focused one.
  unsplit: () =>
    record('unsplit', { script: 'plan-document.json', opts: { fps: 7 } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add Apple Pay to checkout')
      await d.page.getByText('Want a plan first?', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.menu('toggle-right')
      await d.click(d.page.getByRole('button', { name: 'Plan', exact: true }).last())
      await d.click(d.page.getByTestId('open-plan-doc'))
      await d.wait(700)
      const planTab = d.page.locator('[data-doc-tab]').last()
      await d.page.mouse.click(...Object.values(await center(planTab)), { button: 'right' })
      await d.wait(400)
      await d.click(d.page.getByRole('button', { name: 'Split right', exact: true }).last())
      await d.wait(900)
      d.startGif()
      await d.wait(900)
      await d.shot?.('1-split-tabs')
      await d.moveTo(d.page.getByTestId('unsplit').first(), 800)
      await d.wait(500)
      await d.click(d.page.getByTestId('unsplit').first())
      await d.wait(1300)
      await d.shot?.('2-one-group')
      await d.menu('split-right')
      await d.wait(1300)
      await d.shot?.('3-split-panes')
      await d.moveTo(d.page.getByTestId('unsplit-panes'), 800)
      await d.wait(500)
      await d.click(d.page.getByTestId('unsplit-panes'))
      await d.wait(1500)
      await d.shot?.('4-one-pane')
    }),

  // A repo's default project on the PRs page: pick it once on the repo header, and every PR of that repo
  // opens in the project, so its AI review follows the project's memory.
  'pr-default-project': () =>
    record('pr-default-project', { gh: 'prs.json', groups: [{ name: 'Search filters', repos: ['api'], icon: 'search', color: 'blue' }], prep: githubWeb }, async (d) => {
      await d.wait(600)
      await d.menu('toggle-terminal')
      await d.click(d.side('PRs'))
      await d.wait(1600)
      const head = d.page.getByRole('button', { name: /trailhead\/web/ }).first()
      await d.moveTo(head)
      await d.wait(900)
      const pick = d.page.getByTestId('pr-repo-default-project').first()
      await d.click(pick)
      await d.wait(1000)
      await d.shot?.('1-menu')
      await d.click(d.page.locator('.fixed.z-50').getByRole('button', { name: /Search filters/ }).last())
      await d.wait(1400)
      await d.shot?.('2-set')
      const row = d.page.locator('[id^="pr-"]').filter({ hasText: 'Show trip weather on the itinerary' }).first()
      await d.moveTo(row)
      await d.wait(500)
      await row.dblclick()
      await d.side('Show trip weather on the itinerary').waitFor({ timeout: 40_000 })
      await d.wait(2500)
      await d.moveTo(d.side('Show trip weather on the itinerary'))
      await d.wait(1800)
      await d.shot?.('3-opened')
    }),

  // A PR's description, read formatted from the PR menu, then edited and saved back to GitHub.
  'pr-description': () =>
    record('pr-description', { script: 'pr-comments.json', gh: 'pr-description-gh.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.page.getByTitle('More PR actions').first().waitFor({ timeout: 40_000 })
      await d.wait(800)
      d.startGif()
      await d.click(d.page.getByTitle('More PR actions').first())
      await d.wait(500)
      await d.click(d.page.getByRole('button', { name: 'View or edit description' }).first())
      const dialog = d.page.getByTestId('pr-description')
      await dialog.getByText('TRAIL10', { exact: false }).first().waitFor({ timeout: 10_000 })
      await d.wait(1600)
      await d.shot?.('1-view')
      await d.click(dialog.getByTestId('pr-description-edit'))
      const body = dialog.getByTestId('pr-description-body')
      await d.click(body)
      await body.press('ControlOrMeta+End')
      await d.type('\n\n## Testing\n- Try `TRAIL10` and a wrong code in the cart', 22)
      await d.wait(800)
      await d.shot?.('2-edit')
      await d.click(dialog.getByTestId('pr-description-save'))
      await dialog.getByRole('heading', { name: 'Testing' }).waitFor({ timeout: 10_000 })
      await d.wait(2200)
      await d.shot?.('3-saved')
    }),

  // Run on a command Claude suggests types it into the workspace terminal, labelled as Claude's,
  // and sends that command's output back to the chat.
  'run-in-terminal': () =>
    record('run-in-terminal', { script: 'run-in-terminal.json' }, async (d) => {
      await d.wait(500)
      await startWorkspace(d, 'Why won’t the dev server start?')
      const run = d.page.locator('button[title^="Run in the workspace terminal"]').first()
      await run.waitFor({ timeout: 30_000 })
      // The app's tooltip takes the title off while hovered, so hold on to the element itself.
      const button = await run.elementHandle()
      await d.wait(1800)
      await d.shot?.('1-suggested')
      await d.moveTo(button)
      await d.wait(700)
      await d.click(button)
      await d.page.getByText('Node and npm are both new enough', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(3000)
      await d.shot?.('2-sent-back')
    }),

  // Model providers: the model menu groups Claude, Google and OpenAI models; a chat switches to
  // Gemini 4 Neon mid-conversation and Gemini CLI (a stand-in in scripts/demo/bin) answers in the same chat.
  'model-providers': () =>
    record('model-providers', { script: 'output-style.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Why does the booking page load slowly?')
      await d.page.getByText('Three requests run one after another', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(800)
      await d.startGif()
      await d.wait(600)
      await d.click(d.page.getByRole('button', { name: /Opus/ }).last())
      await d.wait(900)
      await d.moveTo(d.page.getByText('Google', { exact: true }).last())
      await d.wait(700)
      await d.shot?.('1-model-menu')
      const neon = await d.page.getByRole('button', { name: /Neon/ }).last().elementHandle()
      await d.moveTo(neon)
      await d.wait(600)
      await d.click(neon)
      await d.wait(700)
      // Escape closes the menu, which covers the message box.
      await d.page.keyboard.press('Escape')
      await d.wait(500)
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Can any of them start before the trip loads?', 28)
      await d.wait(300)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('two round trips instead of three', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(2200)
      await d.shot?.('2-neon-answer')
    }),

  // The bell on the PRs page: which new PRs and which reviews of your own PRs send a desktop notification.
  'pr-notifications': () =>
    record('pr-notifications', { gh: 'prs.json' }, async (d) => {
      await d.wait(600)
      await d.click(d.side('PRs'))
      await d.page.getByText('Show trip weather on the itinerary').waitFor()
      await d.wait(1400)
      await d.click(d.page.getByTestId('pr-notifications-button'))
      const pop = d.page.getByTestId('pr-notifications-popover')
      await pop.waitFor()
      await d.wait(1200)
      await d.shot?.('1-bell')
      await d.moveTo(pop.getByText('Team requests', { exact: true }))
      await d.wait(500)
      await d.click(pop.getByText('Team requests', { exact: true }))
      await d.wait(900)
      await d.moveTo(pop.getByText('When my PR is reviewed', { exact: true }))
      await d.wait(700)
      await d.click(pop.getByText('Comments', { exact: true }))
      await d.wait(1000)
      await d.shot?.('2-toggled')
      await d.moveTo(pop.getByText('All review settings…', { exact: true }))
      await d.wait(1200)
    }),

  // A project thread opens in a split pane: Split right on a workspace, then pick the thread in the
  // empty pane's picker. The thread sits beside the work it started.
  'thread-pane': () =>
    record('thread-pane', { script: 'projects.json', opts: { fps: 7 } }, async (d) => {
      await d.wait(400)
      await d.click(d.side('Trip checkout'))
      await d.page.getByTestId('close-right').click()
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 4)
      await d.page.keyboard.press('Enter')
      await d.page.locator('aside').getByText('Apple Pay button', { exact: true }).first().waitFor({ timeout: 30_000 })
      await d.click(d.side('Apple Pay button'))
      await d.page.getByText('Want me to open the PRs?').first().waitFor({ timeout: 30_000 }).catch(() => {})
      d.startGif()
      await d.wait(1200)
      await d.shot?.('1-workspace')
      await d.menu('split-right')
      await d.wait(1200)
      await d.shot?.('2-picker')
      await d.type('apple', 120)
      await d.wait(900)
      await d.shot?.('3-picker-filtered')
      await d.page.keyboard.press('Enter')
      await d.wait(2500)
      await d.shot?.('4-thread-beside-work')
      // In a half-width pane the Threads list opens over the chat, and picking a thread puts it away.
      await d.click(d.page.getByTestId('toggle-threads').last())
      await d.wait(1600)
      await d.shot?.('5-threads-over-chat')
      await d.click(d.page.getByTestId('threads-panel').getByText('Orchestrator chat', { exact: true }))
      await d.wait(2500)
      await d.shot?.('6-orchestrator-chat')
    }),

  // Settings › Appearance › Chat width: Full stretches messages and the message box across the pane,
  // and long lines in chat code blocks wrap instead of scrolling sideways.
  'chat-width': () =>
    record('chat-width', { script: 'chat-width.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Show each expense in the trip currency')
      await d.page.getByText('Rates are cached per day', { exact: false }).first().waitFor({ timeout: 40_000 })
      // A wide pane, so the centered column and the full width look different.
      await d.menu('toggle-right')
      await d.wait(800)
      d.startGif()
      await d.moveTo(d.page.getByText('toHomeCurrency', { exact: false }).first(), 700)
      await d.wait(1400)
      await d.shot?.('1-standard')
      await d.menu('settings')
      await d.wait(700)
      await d.click(d.page.getByText('Appearance', { exact: true }).first())
      await d.wait(700)
      const section = d.page.getByText('Chat width', { exact: true }).first()
      await section.scrollIntoViewIfNeeded()
      await d.wait(600)
      // Chat format has a Full option too; Chat width's comes after it.
      await d.click(d.page.getByRole('button', { name: 'Full', exact: true }).last())
      await d.wait(900)
      await d.shot?.('2-setting')
      await d.page.keyboard.press('Escape')
      await d.wait(1000)
      await d.moveTo(d.page.getByText('toHomeCurrency', { exact: false }).first(), 700)
      await d.wait(1800)
      await d.shot?.('3-full')
    }),

  // An update's card is dismissed before it downloads; the footer's Update button downloads it, then
  // restarts into it, with the card hidden until the restart.
  'update-dismiss': () =>
    record('update-dismiss', { script: 'updates.json', update: 'update-available.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      const card = d.page.getByTestId('update-card')
      await card.waitFor({ timeout: 30_000 })
      await d.moveTo(card.getByText('Update available'))
      await d.wait(1200)
      await d.shot?.('1-update-available')
      await d.click(card.getByRole('button', { name: 'Dismiss' }))
      await d.wait(1200)
      const update = d.page.getByRole('button', { name: 'Update', exact: true })
      await d.moveTo(update)
      await d.wait(1500)
      await d.shot?.('2-footer-update')
      // Downloads with the card still hidden; the same button then restarts into it.
      await d.click(update)
      await d.wait(3500)
      await d.moveTo(update)
      await d.wait(1200)
      await d.shot?.('3-downloaded')
      await d.click(update)
      await d.page.getByTestId('update-card').getByText('Restarting…').first().waitFor({ timeout: 30_000 })
      await d.wait(1800)
      await d.shot?.('4-restarting')
    }),

  // After an update, the first launch shows that release's highlights, a GIF each. All highlights lists
  // every one so far; picking one opens it, and Show me spotlights it.
  'whats-new': () =>
    record('whats-new', { whatsNew: '0.4.1', opts: { bubbles: true } }, async (d) => {
      const card = d.page.getByTestId('whats-new-card')
      await card.waitFor({ timeout: 20_000 })
      await d.wait(2500)
      await d.shot?.('1-card')
      await d.click(card.getByRole('button', { name: 'Next', exact: true }))
      await d.wait(3500)
      await d.shot?.('2-second')
      await d.click(card.getByRole('button', { name: 'All highlights' }))
      const list = d.page.getByTestId('whats-new-history')
      await list.waitFor()
      await d.wait(2500)
      await d.shot?.('3-history')
      await d.click(list.getByRole('button', { name: /Ask how Choo Choo works/ }))
      await d.wait(3500)
      await d.shot?.('4-picked')
      await d.click(card.getByRole('button', { name: 'Show me' }))
      await d.wait(2500)
      await d.shot?.('5-show-me')
      await d.page.keyboard.press('Escape')
      await d.wait(800)
    }),

  // A chat's turn is cut off by a restart and picks up in the same chat when the app opens again.
  // Screenshots only (CHOO_DEMO_SHOTS); no GIF.
  'resume-after-restart': () =>
    record('resume-after-restart', { script: 'updates.json', opts: { noGif: true } }, async (d, relaunch) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add trip notes to the itinerary page')
      await d.page.getByText('Now running the tests', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(1500)
      await d.shot?.('5-running-before-restart')
      const d2 = await relaunch()
      await d2.menu('toggle-terminal')
      await d2.click(d2.side('Trip notes on the itinerary'))
      await d2.wait(800)
      await d2.page.getByText('Trip notes now show under the itinerary', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d2.wait(1200)
      await d2.shot?.('6-picked-up-after-restart')
    }),

  // Settings search: type to find a setting in any section, Enter jumps to it and flashes the row.
  stop: () =>
    record('stop', { script: 'stop.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Run the end-to-end tests')
      await d.page.getByText('npm run test:e2e', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(1500)
      await d.shot?.('1-working')
      // This Claude ignores the stop, as a stuck one would: Stopping…, then Force stop.
      await d.click(d.page.getByTestId('stop-button'))
      await d.wait(900)
      await d.shot?.('2-stopping')
      await d.page.locator('[data-testid="stop-button"][data-stopping="slow"]').waitFor({ timeout: 30_000 })
      await d.moveTo(d.page.getByTestId('stop-button'))
      await d.wait(1200)
      await d.shot?.('3-force-stop')
      await d.click(d.page.getByTestId('stop-button'))
      await d.page.getByTestId('stopped-marker').waitFor({ timeout: 30_000 })
      await d.wait(1800)
      await d.shot?.('4-stopped')
      // The test run it started is gone too.
      let left = ''
      try {
        left = execFileSync('pgrep', ['-f', 'sleep 6011']).toString().trim()
      } catch {}
      console.log(left ? `stop: test run still alive (${left})` : 'stop: test run process is gone')
    }),

  // A long wait reads as what it is (the run it waits on and for how long), and Check in answers
  // "what are you doing?" from the chat so far while the turn keeps going.
  'check-in': () =>
    record('check-in', { script: 'check-in.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Ship the trip notes page once CI passes')
      await d.page.getByText('Waiting on run 48213', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(4500)
      await d.shot?.('1-waiting')
      await d.click(d.page.getByRole('button', { name: 'Check in' }))
      await d.page.getByText('checks the run every 20 seconds', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(2200)
      await d.shot?.('2-check-in')
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('How’s it going?', 45)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Going fine, just slow', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(2500)
      await d.shot?.('3-status-question')
      await d.page.keyboard.press('Escape')
      await d.wait(800)
    }),

  // A pasted Slack thread link starts a workspace; the agent reads the thread with its own Slack tools.
  'slack-link': () =>
    record('slack-link', { script: 'slack-link.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      const plus = d.side('trailhead-web').locator('xpath=ancestor::*[.//button[@title="New workspace"]][1]').locator('button[title="New workspace"]').first()
      await d.moveTo(d.side('trailhead-web'))
      await d.click(plus)
      await d.wait(900)
      await d.click(d.page.locator('button[title^="Start from a PR"]').first())
      await d.wait(700)
      await d.click(d.page.locator('.fixed.z-50').getByRole('button', { name: 'Slack', exact: true }))
      await d.wait(1200)
      await d.shot?.('1-slack-tab')
      await d.page.keyboard.insertText('https://trailhead.slack.com/archives/C07TRIPS/p1764770040112200')
      await d.wait(1400)
      await d.shot?.('2-pasted')
      await d.click(d.page.locator('.fixed.z-50').getByText('Slack thread', { exact: true }))
      await d.wait(800)
      await d.click(d.page.getByTestId('new-workspace-input').first())
      await d.type('Fix the bug reported here', 30)
      await d.wait(500)
      await d.page.keyboard.press('Enter')
      await d.page.getByText("I didn't reply in Slack", { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(800)
      // The tool call shows what the agent read.
      await d.click(d.page.getByText('slack_read_thread', { exact: false }).first())
      await d.wait(2500)
      await d.shot?.('3-read-thread')
    }),

  // Settings > Integrations > Claude Duet: the dispatcher starts and shows Connected with its link. The
  // stand-in claude then asks it to start a workspace (as Claude Duet would), which appears and plans.
  'claude-duet': () => {
    process.env.CHOO_DEMO_DUET = join(__dirname, 'scripts', 'duet-requests.json')
    return record('claude-duet', { script: 'duet.json', opts: { fps: 7 } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await d.menu('settings')
      await d.wait(700)
      await d.click(d.page.getByRole('tab', { name: 'Integrations', exact: true }))
      await d.page.getByText('Claude Duet', { exact: true }).first().waitFor()
      await d.wait(900)
      await d.click(d.page.locator('input[type=checkbox]').last())
      await d.page.getByText('Connected', { exact: true }).first().waitFor({ timeout: 15_000 })
      await d.wait(1200)
      await d.shot?.('1-connected')
      // It starts in auto mode, so the Claude app can always allow its messages, on a light model.
      const model = d.page.getByLabel('Dispatcher model')
      await d.page.getByRole('button', { name: 'Restart', exact: true }).scrollIntoViewIfNeeded()
      await d.wait(400)
      await d.moveTo(d.page.locator('label', { hasText: 'Start in auto mode' }).locator('input').first(), 600)
      await d.wait(1400)
      await d.moveTo(model, 500)
      await d.wait(1400)
      await d.shot?.('2-auto-mode')
      await d.page.keyboard.press('Escape')
      const row = d.side('Save cart items for later')
      await row.waitFor({ timeout: 30_000 })
      await d.wait(600)
      await d.click(row)
      await d.page.getByText("I'll wait for your OK", { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(2500)
      await d.shot?.('3-planned')
    }).finally(() => delete process.env.CHOO_DEMO_DUET)
  },

  // The chat's outline: a slim rail of ticks on its right edge, one per message you sent. Hovering lists
  // them by first line, and clicking one jumps there.
  'chat-outline': () =>
    record('chat-outline', { script: 'chat-outline.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a packing list to each trip')
      await d.page.getByText('Want suggestions based on', { exact: false }).first().waitFor({ timeout: 40_000 })
      const send = async (text, reply) => {
        await d.page.getByTestId('composer-input').first().click()
        await d.page.keyboard.type(text, { delay: 4 })
        await d.page.keyboard.press('Enter')
        await d.page.getByText(reply, { exact: false }).first().waitFor({ timeout: 30_000 })
        await d.wait(600)
      }
      await send('Show an empty state when the list has nothing in it', 'Nothing packed yet')
      await send('Suggest items from the weather forecast', 'kept the rules in one table')
      await send('Run the tests for the packing list', 'All 18 packing tests pass')
      await send('Add a way to share the list', 'A toast confirms the copy')
      await d.menu('toggle-right')
      await d.wait(800)
      d.startGif()
      const rail = d.page.getByTestId('chat-outline').first()
      await d.moveTo(rail, 900)
      await d.wait(900)
      const list = d.page.getByTestId('chat-outline-list').first()
      await d.moveTo(list.getByRole('button', { name: 'Run the tests for the packing list' }), 500)
      await d.wait(500)
      await d.shot?.('1-hover')
      await d.click(list.getByRole('button', { name: 'Add a packing list to each trip' }), 500)
      await d.wait(1400)
      await d.moveTo(d.page.getByText('Packing suggestions now use', { exact: false }).first(), 500)
      await d.wait(1200)
      await d.shot?.('2-jumped')
      // A tick jumps too, without opening the list first.
      await d.click(rail.getByRole('button', { name: 'Suggest items from the weather forecast' }).last(), 900)
      await d.wait(1400)
      await d.moveTo(d.page.getByText('Packing suggestions now use', { exact: false }).first(), 500)
      await d.wait(1200)
      await d.shot?.('3-tick')
    }),

  // The ring in the message box shows how full this chat's context window is; click it for the graphs.
  'context-ring': () =>
    record('context-ring', { script: 'context-ring.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a seat map to the booking page')
      await d.page.getByText('clicking a free seat picks it', { exact: false }).waitFor({ timeout: 30_000 })
      const ring = d.page.getByTestId('context-ring')
      await ring.waitFor({ timeout: 15_000 })
      await d.moveTo(ring)
      await d.wait(1800)
      await d.shot?.('1-ring')
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add a legend for the seat colors', 35)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Added a legend', { exact: false }).waitFor({ timeout: 30_000 })
      await d.page.getByText('73%', { exact: true }).waitFor({ timeout: 15_000 })
      await d.moveTo(ring)
      await d.wait(1800)
      await d.shot?.('2-amber')
      await d.click(ring)
      await d.wait(2500)
      await d.shot?.('3-graphs')
      await d.page.keyboard.press('Escape')
      await d.wait(600)
    }),

  // After a reply, Claude Code's suggested next prompt shows greyed out in the empty message box; Tab takes it.
  'prompt-suggestions': () =>
    record('prompt-suggestions', { script: 'prompt-suggestions.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a price breakdown to the checkout page')
      await d.page.getByText('shows a price breakdown', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(800)
      // Claude Code skips the first turn of a session, so the GIF starts with the second message.
      d.startGif()
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Show taxes and fees as separate lines', 30)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('their own lines', { exact: false }).waitFor({ timeout: 30_000 })
      const ghost = d.page.getByTestId('composer-suggestion').first()
      await ghost.waitFor({ timeout: 15_000 })
      await d.moveTo(ghost.locator('kbd'))
      await d.wait(1800)
      await d.shot?.('1-suggestion')
      await d.page.keyboard.press('Tab')
      await d.wait(1200)
      await d.shot?.('2-tab')
      await d.page.keyboard.press('Enter')
      await d.page.getByText('All pass', { exact: false }).waitFor({ timeout: 30_000 })
      await ghost.waitFor({ timeout: 15_000 })
      await d.wait(2200)
      await d.shot?.('3-next')
    }),

  // The live line says Compacting, not Thinking, while Claude Code compacts the conversation.
  compacting: () =>
    record('compacting', { script: 'compacting.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Refactor the booking flow into one state machine')
      await d.page.getByText('Compacting', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(3500)
      await d.shot?.('1-compacting')
      await d.page.getByText('Claude Code compacted it', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(2500)
      await d.shot?.('2-done')
    }),

  'stop-queued': () =>
    record('stop-queued', { script: 'stop.json', settings: { whileRunning: 'queue' }, opts: { noGif: true } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add search filters for price and distance')
      await d.page.getByText('npm test -- search', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(800)
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Then add a reset filters button', 20)
      await d.page.keyboard.press('Enter')
      await d.wait(1200)
      await d.shot?.('5-queued')
      await d.page.keyboard.press('Escape')
      await d.page.getByTestId('stopped-marker').waitFor({ timeout: 30_000 })
      await d.wait(1200)
      await d.shot?.('6-stopped-queued-back')
      let left = ''
      try {
        left = execFileSync('pgrep', ['-f', 'sleep 6012']).toString().trim()
      } catch {}
      console.log(left ? `stop-queued: test run still alive (${left})` : 'stop-queued: test run process is gone')
    }),

  // Settings > Prompts > Output style sets how Claude writes in every chat; a chat can still pick its own.
  'output-style': () =>
    record('output-style', { script: 'output-style.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      // The chat is set up before the GIF starts; the GIF shows the setting, then the chat's menu.
      await startWorkspace(d, 'Why does the booking page load slowly?')
      await d.page.getByText('Three requests run one after another', { exact: false }).waitFor({ timeout: 30_000 })
      await d.wait(1000)
      await d.startGif()
      await d.menu('settings')
      await d.wait(700)
      await d.click(d.page.getByText('Prompts', { exact: true }).first())
      await d.wait(500)
      const select = d.page.locator('select').filter({ has: d.page.locator('option[value="@custom"]') }).first()
      await d.click(select)
      await select.selectOption('@custom')
      await d.wait(900)
      const box = d.page.getByPlaceholder('Answer in short paragraphs', { exact: false })
      await d.click(box)
      await d.type('Lead with the result. Then at most three bullets.', 25)
      await d.page.getByText('Custom output style', { exact: true }).click()
      await d.wait(700)
      await d.shot?.('1-settings')
      await d.page.keyboard.press('Escape')
      await d.wait(600)
      await d.click(d.page.getByRole('button', { name: /Opus/ }).last())
      await d.wait(500)
      const section = d.page.getByText('Output style', { exact: true }).last()
      await section.scrollIntoViewIfNeeded()
      await d.wait(600)
      await d.moveTo(d.page.getByText('Settings default', { exact: false }).first())
      await d.wait(1400)
      await d.shot?.('2-chat-menu')
    }),

  // Settings > Appearance > Build your own: a palette docks beside a real workspace and recolors it live.
  'custom-theme': () =>
    record('custom-theme', { script: 'pr-comments.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(800)
      d.startGif()
      await d.menu('settings')
      await d.wait(700)
      await d.click(d.page.getByText('Appearance', { exact: true }).first())
      await d.wait(900)
      await d.click(d.page.getByText('Build your own', { exact: true }).first())
      const palette = d.page.getByText('Custom theme', { exact: true }).first()
      await palette.waitFor()
      await d.wait(1200)
      await d.shot?.('1-palette')
      const start = d.page.locator('select').filter({ has: d.page.locator('option', { hasText: 'Forest' }) }).first()
      await d.click(start)
      await start.selectOption({ label: 'Forest' })
      await d.wait(1400)
      const hex = (label) => d.page.locator('label').filter({ hasText: new RegExp(`^${label}`) }).locator('input:not([type=color])').first()
      for (const [label, color] of [['Background', '#10231c'], ['Panels', '#163027'], ['Sidebar', '#0c1c16']]) {
        const box = hex(label)
        await d.click(box)
        await box.selectText()
        await d.type(color, 60)
        await d.wait(600)
      }
      await d.wait(1000)
      await d.shot?.('2-edited')
      await d.click(d.page.getByRole('button', { name: 'Done', exact: true }).first())
      await d.wait(1800)
      await d.shot?.('3-done')
    }),

  'settings-search': () =>
    record('settings-search', {}, async (d) => {
      await d.wait(600)
      await d.menu('settings')
      await d.wait(900)
      const box = d.page.getByRole('searchbox', { name: 'Search settings' })
      await d.click(box)
      await d.type('notif', 90)
      await d.wait(1400)
      await d.shot?.('settings-search-results')
      await d.page.keyboard.press('ArrowDown')
      await d.wait(500)
      await d.page.keyboard.press('ArrowDown')
      await d.wait(700)
      await d.page.keyboard.press('Enter')
      await d.wait(500)
      await d.shot?.('settings-search-jump')
      await d.wait(1600)
      await d.page.keyboard.press('Meta+f')
      await d.type('dark mode', 90)
      await d.wait(1200)
      await d.page.keyboard.press('Enter')
      await d.wait(400)
      await d.shot?.('settings-search-theme')
      await d.wait(2000)
    }),

  // Settings › General: pick a train sound for when an agent finishes or needs you, and play it.
  'train-sounds': () =>
    record('train-sounds', {}, async (d) => {
      await d.wait(600)
      await d.menu('settings')
      await d.wait(900)
      const row = (label) => d.page.locator('div.flex.items-start.gap-4').filter({ has: d.page.getByText(label, { exact: true }) })
      await row('Sound when done').scrollIntoViewIfNeeded()
      await d.page.mouse.wheel(0, 120)
      await d.wait(1200)
      const done = row('Sound when done').locator('select')
      await d.moveTo(done)
      await d.wait(500)
      await done.selectOption('whistle')
      await d.wait(1200)
      await d.shot?.('1-whistle')
      await d.click(row('Sound when done').getByRole('button', { name: 'Play' }))
      await d.wait(1200)
      const ask = row('Sound when it needs you').locator('select')
      await d.moveTo(ask)
      await d.wait(500)
      await ask.selectOption('bell')
      await d.wait(1200)
      await d.shot?.('2-bell')
      await d.click(row('Sound when it needs you').getByRole('button', { name: 'Play' }))
      await d.wait(1800)
    }),

  // The PRs page: PRs waiting on your review and your own, grouped by repo, with filters.
  'prs-page': () =>
    record('prs-page', { gh: 'prs.json', opts: { fps: 7 } }, async (d) => {
      await d.wait(600)
      await d.click(d.side('PRs'))
      await d.wait(1800)
      await d.moveTo(d.page.getByText('Show trip weather on the itinerary'))
      await d.wait(1400)
      await d.shot?.('prs')
      await d.moveTo(d.page.getByText('Rate limit the search endpoint'))
      await d.wait(1000)
      await d.click(d.page.getByRole('button', { name: /^Mine/ }))
      await d.wait(1800)
      await d.click(d.page.getByRole('button', { name: /^All/ }))
      await d.wait(1600)
      // Fold a repo to hide its PRs for now, then bring them back.
      await d.click(d.page.getByRole('button', { name: /trailhead\/api/ }))
      await d.wait(1400)
      await d.shot?.('prs-folded')
      await d.click(d.page.getByRole('button', { name: /trailhead\/api/ }))
      await d.wait(1200)
      // Temporary filters: small dropdowns that stay set while you look elsewhere, cleared with Reset.
      await d.click(d.page.getByRole('button', { name: /^Author/ }))
      await d.wait(700)
      await d.shot?.('prs-author-menu')
      await d.click(d.page.locator('.fixed.z-50').getByRole('button', { name: /maya-chen/ }))
      await d.wait(500)
      await d.page.keyboard.press('Escape')
      await d.click(d.page.getByRole('button', { name: /^Review/ }))
      await d.wait(500)
      await d.click(d.page.locator('.fixed.z-50').getByRole('button', { name: /Not approved yet/ }))
      await d.wait(400)
      await d.page.keyboard.press('Escape')
      await d.wait(1200)
      await d.shot?.('prs-quick')
      await d.click(d.side('Home'))
      await d.wait(1000)
      await d.click(d.side('PRs'))
      await d.wait(1400)
      await d.shot?.('prs-quick-back')
      // Which repos this computer watches is a setting behind the cogwheel.
      await d.click(d.page.getByTitle(/^Repos to watch/))
      await d.wait(1000)
      await d.shot?.('prs-watch')
      await d.page.keyboard.press('Escape')
      await d.wait(500)
      await d.click(d.page.getByRole('button', { name: 'Reset' }))
      await d.wait(1600)
      // Sort, remembered on this computer: the biggest changes first, repos following their first PR.
      await d.click(d.page.getByRole('button', { name: /^Sort:/ }))
      await d.wait(800)
      await d.shot?.('prs-sort-menu')
      await d.click(d.page.locator('.fixed.z-50').getByRole('button', { name: 'Largest change' }))
      await d.moveTo(d.page.getByText('Offline trail maps'))
      await d.wait(1800)
      await d.shot?.('prs-sorted')
    }),

  // Automation rules: When a PR opens in a repo, If the author isn't me and half the 5-hour window is
  // left, Then add it to the project and draft a review. Test this rule checks it against open PRs.
  'automation-rules': () =>
    // An API key setting means no plan window to read, so the budget check doesn't wait on the stand-in claude.
    record('automation-rules', { gh: 'automation-rules-gh.json', settings: { anthropicApiKey: 'demo-no-plan-window' }, opts: { fps: 5, width: 960 } }, async (d) => {
      const ed = d.page.locator('[data-automation-editor]')
      // The editor is taller than the window: bring what's next into view before pointing at it.
      const into = async (el) => {
        await el.evaluate((n) => n.scrollIntoView({ block: 'center' }))
        await d.wait(300)
        return el
      }
      const pick = async (label, value) => {
        const el = await into(ed.getByLabel(label, { exact: true }).last())
        await d.click(el)
        await el.selectOption(value)
        await d.wait(300)
      }
      await d.wait(500)
      await d.click(d.side('Automations'))
      await d.wait(900)
      d.startGif()
      await d.click(d.page.getByRole('button', { name: 'New automation' }))
      await d.wait(400)
      await d.type('Review new web PRs', 26)
      await pick('When', 'github')
      await pick('GitHub event', 'pr_opened')
      await d.click(ed.getByLabel('Repos to watch'))
      await d.type('trailhead/web', 40)
      await d.wait(400)
      // If: not my own PRs, not huge, and only with half the 5-hour window left.
      await pick('Add condition', 'author')
      await pick('Operator', 'is_not_me')
      await pick('Add condition', 'size')
      await d.click(ed.getByLabel('Lines changed value'))
      await d.type('800', 60)
      await pick('Add condition', 'budget_5h')
      await d.wait(600)
      await d.shot?.('1-if')
      // Then: route it to the project and draft a review there.
      await d.click(await into(ed.getByTitle('Remove action').first()))
      await pick('Add action', 'add_to_project')
      await pick('Add action', 'open_workspace')
      await d.wait(900)
      await d.shot?.('2-then')
      await d.click(await into(ed.getByRole('button', { name: 'Test this rule' })))
      await ed.locator('[data-test-results]').getByText(/Would run|No match/).first().waitFor({ timeout: 60_000 })
      await d.moveTo(await into(ed.locator('[data-test-results]')))
      await d.wait(2600)
      await d.shot?.('3-test')
      await d.click(await into(ed.getByRole('button', { name: 'Create' })))
      await d.wait(1200)
      await d.moveTo(await into(d.page.getByText('Review new web PRs').first()))
      await d.wait(2200)
      await d.shot?.('4-list')
    }),

  // GitHub links in a reply turn into short pills with a state dot; hovering one shows a small card.
  'link-previews': () =>
    record('link-previews', { script: 'links.json', gh: 'links-gh.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a date range picker to trip search for https://github.com/trailhead/web/issues/471')
      const pill = (label) => d.page.locator('a.gh-pill', { hasText: label }).first()
      await pill('web#488').waitFor({ timeout: 30_000 })
      await d.wait(1600)
      await d.moveTo(pill('web#488'), 700)
      await d.wait(1500)
      await d.shot?.('1-pr-card')
      // Into the card: it stays open while the pointer is on it.
      await d.moveTo(d.page.getByRole('dialog', { name: 'Link preview' }).getByText('Open in Choo Choo'), 500)
      await d.wait(1300)
      await d.moveTo(pill('api#241'), 700)
      await d.wait(1600)
      await d.shot?.('2-merged-card')
      await d.moveTo(pill('web#471'), 700)
      await d.wait(1600)
      await d.shot?.('3-issue-card')
      await d.moveTo(d.page.locator('a[data-gh-link="file"]').first(), 700)
      await d.wait(1700)
      await d.shot?.('4-file-card')
      await d.moveTo(d.page.getByTestId('composer-input').first(), 600)
      await d.wait(900)
    }),

  // A claude.ai artifact link in a reply opens live in a tab beside the chat, and stays open as a tab.
  artifacts: () =>
    record('artifacts', { script: 'artifacts.json' }, async (d) => {
      d.overWebviews = true
      await d.wait(500)
      await d.menu('toggle-terminal')
      d.startGif()
      await startWorkspace(d, 'Where does the v2 onboarding milestone stand?')
      const pill = d.page.locator('a[data-artifact-link]').first()
      await pill.waitFor({ timeout: 30_000 })
      await d.wait(1400)
      await d.shot?.('1-pill')
      await d.menu('toggle-right')
      await d.wait(300)
      await d.click(pill)
      const view = d.page.getByTestId('artifact-view')
      await view.waitFor({ timeout: 10_000 })
      await d.wait(2200)
      await d.shot?.('2-artifact-tab')
      // The artifact is live: hovering a ticket lights up what it blocks.
      const box = await view.boundingBox()
      const at = (x, y) => ({ boundingBox: async () => ({ x: box.x + x, y: box.y + y, width: 1, height: 1 }) })
      await d.moveTo(at(28 + 254 + 60, 36 + 108 + 204 + 24), 700)
      await d.wait(1600)
      await d.shot?.('3-hover')
      // Back to the chat: the artifact stays open as a tab.
      await d.click(d.page.getByRole('button', { name: /^Where does the v2/ }).first())
      await d.wait(1400)
      await d.shot?.('4-back-to-chat')
      // Its tab again: still loaded, no reload.
      await d.click(d.page.locator('[data-doc-tab^="https://claude.ai/artifact/"] button').first())
      await d.wait(2000)
      await d.shot?.('5-tab-again')
    }),

  // A project chat routes a request to a new thread, the thread starts a workspace (git worktree) in
  // each repo, and the workspace agents do the work.
  'projects-threads': () =>
    record('projects-threads', { script: 'projects.json' }, async (d) => {
      await d.wait(600)
      await d.click(d.side('Trip checkout'))
      await d.menu('toggle-right')
      await d.wait(700)
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 22)
      await d.wait(300)
      await d.page.keyboard.press('Enter')
      await d.wait(3000)
      await d.click(d.side('Apple Pay at checkout'))
      await d.wait(3600)
      await d.click(d.side('Apple Pay button'))
      await d.menu('toggle-right')
      await d.wait(200)
      await d.menu('toggle-terminal')
      await d.wait(7000)
      await d.click(d.page.getByText('ApplePayButton.tsx').last())
      await d.wait(3000)
    }),

  // A thread resolves on its own once its work is archived (or its PRs merged or closed): it leaves the
  // sidebar, stays under Resolved and in ⌘K, and Reopen brings it back.
  // A project's Pull requests row lists every PR in its work, whichever thread owns it; each PR also
  // stays under its thread.
  'project-prs': () =>
    record('project-prs', { script: 'project-prs.json', gh: 'project-prs-gh.json' }, async (d) => {
      await d.wait(400)
      await d.menu('toggle-terminal')
      // A colleague's PR, opened here to review: it has no thread, so it goes in the Pull requests row.
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.page.getByRole('button', { name: 'Review', exact: true }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByRole('button', { name: 'Review', exact: true }).first())
      await d.click(d.page.getByTestId('review-project').first())
      await d.click(d.page.getByRole('button', { name: 'Trip checkout' }).last())
      await d.page.getByTestId('review-memory').getByText('Trip checkout project').first().waitFor({ timeout: 10_000 })
      // The project's own thread starts work with PRs of its own; those stay under the thread.
      await d.click(d.side('Trip checkout'))
      await d.page.getByTestId('close-right').click().catch(() => {})
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 4)
      await d.page.keyboard.press('Enter')
      const row = d.page.getByTestId('project-prs').first()
      await row.waitFor({ timeout: 40_000 })
      await d.click(d.side('Apple Pay at checkout'))
      await d.page.getByText('Want me to open the PRs?').first().waitFor({ timeout: 40_000 })
      await d.wait(1200)
      d.startGif()
      await d.moveTo(row.getByText('Promo code in the cart').first())
      await d.wait(1600)
      await d.shot?.('1-pull-requests-row')
      await d.moveTo(d.side('Payment intent endpoint'))
      await d.wait(1400)
      await d.shot?.('2-thread-prs')
      await d.click(row.getByText('Pull requests', { exact: true }))
      await d.wait(1200)
      await d.shot?.('3-row-folded')
      await d.click(row.getByText('Pull requests', { exact: true }))
      await d.wait(1000)
      await d.click(row.getByText('Promo code in the cart').first())
      await d.wait(2200)
      await d.shot?.('4-opened')
    }),

  // Home's "Pick up where you left off": the threads and workspaces you were in most recently, with
  // their last message and PR. Then the opt-in Slack and Notion row, and Start workspace from a mention.
  'home-recent': () =>
    record('home-recent', { script: 'home-recent.json', gh: 'home-recent-gh.json' }, async (d) => {
      const home = async () => {
        await d.click(d.side('Home'))
        await d.wait(900)
      }
      await d.wait(400)
      await d.menu('toggle-terminal')
      await d.click(d.side('Trip checkout'))
      await d.page.getByTestId('close-right').click()
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 4)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Want me to open the PRs?').first().waitFor({ timeout: 40_000 })
      await startWorkspace(d, 'Add a dark mode toggle to the header')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await startWorkspace(d, 'Fix the flaky orders test')
      await d.wait(1500)
      await home()
      d.startGif()
      await d.page.getByTestId('recent-row').nth(2).waitFor({ timeout: 10_000 })
      await d.wait(2500)
      await d.shot?.('1-pick-up')
      await d.moveTo(d.page.getByTestId('recent-row').nth(1), 500)
      await d.wait(900)
      await d.click(d.page.getByText('Also show Slack and Notion mentions…'))
      await d.page.getByTestId('mention-row').first().waitFor({ timeout: 20_000 })
      await d.wait(1500)
      await d.shot?.('2-mentions')
      await d.click(d.page.getByTestId('mention-row').first().getByRole('button', { name: 'Start workspace' }))
      await d.wait(1800)
      await d.shot?.('3-start-from-mention')
      await d.click(d.page.getByTestId('new-workspace-input').first())
      await d.type('Find why it fails on CI and fix it', 26)
      await d.wait(900)
      await d.shot?.('4-composer')
      // Open in project: the mention becomes a new thread in a project, which reads it and suggests a plan.
      await home()
      const gift = d.page.getByTestId('mention-row').filter({ hasText: 'Gift card balance' }).first()
      await gift.waitFor({ timeout: 10_000 })
      await d.click(gift.getByTestId('mention-project'))
      await d.wait(700)
      await d.shot?.('5-open-in-project')
      await d.click(d.page.getByRole('button', { name: 'Trip checkout', exact: true }).last())
      await d.page.getByText('Want me to start it?', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(2500)
      await d.shot?.('6-project-thread')
    }),

  'resolve-threads': () =>
    record('resolve-threads', { script: 'projects.json' }, async (d) => {
      const archiveRow = (title) => d.side(title).locator('xpath=ancestor::div[@role="button"][1]').locator('button[title="Archive workspace"]')
      await d.wait(400)
      await d.click(d.side('Trip checkout'))
      await d.page.getByTestId('close-right').click()
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 4)
      await d.page.keyboard.press('Enter')
      await d.wait(2600)
      await d.click(d.side('Apple Pay at checkout'))
      await d.page.locator('aside').getByText('Payment intent endpoint', { exact: true }).first().waitFor()
      // Both workspaces finish and the thread reports back.
      await d.page.getByText('Want me to open the PRs?').first().waitFor({ timeout: 30_000 })
      // The GIF starts here: projects-threads already shows a thread starting its work.
      d.startGif()
      await d.wait(1200)
      await d.shot?.('1-thread-with-work')
      await d.moveTo(d.side('Apple Pay button'))
      await d.click(archiveRow('Apple Pay button'), 300)
      await d.wait(1400)
      await d.moveTo(d.side('Payment intent endpoint'))
      await d.click(archiveRow('Payment intent endpoint'), 300)
      await d.page.getByTestId('resolved-banner').waitFor({ timeout: 10_000 })
      await d.wait(1400)
      await d.shot?.('2-resolved-on-screen')
      await d.click(d.side('Trip checkout'))
      await d.wait(1200)
      await d.click(d.page.getByTestId('resolved-toggle'))
      await d.wait(1400)
      await d.shot?.('3-sidebar-resolved')
      await d.menu('search')
      await d.wait(400)
      await d.type('apple pay', 60)
      await d.wait(1500)
      await d.shot?.('4-palette')
      await d.page.keyboard.press('Escape')
      await d.wait(400)
      const row = d.page.locator('aside').getByText('Apple Pay at checkout', { exact: true }).first()
      await d.moveTo(row)
      await d.click(row.locator('xpath=ancestor::div[@role="button"][1]').getByRole('button', { name: 'Reopen' }), 300)
      await d.wait(1500)
      await d.shot?.('5-reopened')
    }),

  // Rename a thread, regenerate its name with Haiku, widen the Threads panel and expand it over the pane.
  'thread-names': () =>
    record('thread-names', { script: 'projects.json' }, async (d) => {
      await d.wait(400)
      await d.click(d.side('Trip checkout'))
      await d.page.getByTestId('close-right').click()
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 4)
      await d.page.keyboard.press('Enter')
      await d.wait(2600)
      await d.click(d.side('Apple Pay at checkout'))
      await d.page.getByText('Want me to open the PRs?').first().waitFor({ timeout: 30_000 })
      d.startGif()
      await d.wait(1000)
      // Drag the Threads panel wider by its left edge.
      const edge = d.page.getByTestId('threads-panel').getByTestId('panel-edge-right')
      const box = await edge.boundingBox()
      await d.page.mouse.move(box.x + 4, box.y + 300, { steps: 8 })
      await d.page.mouse.down()
      await d.page.mouse.move(box.x - 180, box.y + 300, { steps: 20 })
      await d.wait(500)
      await d.shot?.('1-dragging')
      await d.page.mouse.up()
      await d.wait(800)
      // Rename it from the Threads panel: double-click the title.
      const row = d.page.getByTestId('threads-panel').getByTestId('thread-row').filter({ has: d.page.getByText('Apple Pay at checkout', { exact: true }) })
      await d.moveTo(row)
      await row.getByText('Apple Pay at checkout', { exact: true }).dblclick()
      await d.wait(300)
      await d.type('Wallet payments', 70)
      await d.wait(300)
      await d.shot?.('2-renaming')
      await d.page.keyboard.press('Enter')
      await d.wait(1200)
      await d.shot?.('3-renamed')
      // Regenerate it from the sidebar's right-click menu.
      await d.moveTo(d.side('Wallet payments'))
      await d.side('Wallet payments').click({ button: 'right' })
      await d.wait(500)
      await d.shot?.('4-menu')
      await d.click(d.page.getByText('Regenerate name', { exact: true }), 300)
      await d.side('Apple Pay checkout').waitFor({ timeout: 10_000 })
      await d.wait(1200)
      await d.shot?.('5-regenerated')
      // Expand the Threads panel over the pane.
      await d.click(d.page.getByTestId('expand-threads'))
      await d.wait(1400)
      await d.shot?.('6-expanded')
      await d.click(d.page.getByTestId('threads-panel').getByTestId('thread-row').filter({ has: d.page.getByText('Apple Pay checkout', { exact: true }) }))
      await d.wait(1400)
      await d.shot?.('7-back-to-chat')
    }),

  // Drag a project row up or down the Projects section to reorder; the order sticks.
  'reorder-projects': () =>
    record(
      'reorder-projects',
      {
        groups: [
          { name: 'Search filters', repos: ['web', 'api'], icon: 'search', color: 'blue' },
          { name: 'Faster itineraries', repos: ['api'], icon: 'zap', color: 'amber' },
          { name: 'Gift cards', repos: ['web'], icon: 'gem', color: 'green' }
        ],
        opts: { trimStart: 0.5 }
      },
      async (d, relaunch) => {
        await d.wait(700)
        await d.shot?.('1-before')
        // Gift cards to the top, above Trip checkout.
        await d.drag(d.side('Gift cards'), d.side('Trip checkout'), { ms: 1100 })
        await d.wait(900)
        await d.shot?.('2-moved-to-top')
        // Trip checkout down to the bottom, below Faster itineraries.
        await d.drag(d.side('Trip checkout'), d.side('Faster itineraries'), { below: true, ms: 1100 })
        await d.moveTo(d.page.getByText('Choo Choo', { exact: true }).last(), 700)
        await d.wait(1200)
        await d.shot?.('3-moved-to-bottom')
        // The order is saved: it's the same after the app opens again (past the end of the GIF).
        if (d.shot) await (await relaunch()).shot('4-after-restart')
      }
    ),

  // File tabs: a diff split out beside the chat, the next file opening on that side whatever was
  // clicked last, a tab dragged back across, and the right-click menu closing a pane's tabs.
  'file-tabs': () =>
    record('file-tabs', { script: 'workspaces.json' }, async (d) => {
      const tab = (path) => d.page.locator(`[data-doc-tab="${path}"]`).first()
      const item = (name) => d.page.getByRole('button', { name, exact: true }).last()
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a dark mode toggle to the header')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1500)
      const right = d.page.locator('button[title="src/theme.ts"]')
      if (!(await right.count())) await d.menu('toggle-right')
      await d.wait(800)
      d.startGif()
      await d.click(d.page.locator('button[title="src/theme.ts"]').first())
      await d.wait(1000)
      await d.shot?.('1-diff-over-chat')
      await d.moveTo(tab('src/theme.ts'))
      await d.page.mouse.click(...Object.values(await center(tab('src/theme.ts'))), { button: 'right' })
      await d.wait(900)
      await d.shot?.('2-tab-menu')
      await d.click(item('Split right'))
      await d.wait(1200)
      // Click into the chat, then open another file: it still opens on the file side.
      await d.click(d.page.getByTestId('composer-input').first())
      await d.wait(500)
      await d.click(d.page.locator('button[title="src/components/ModeToggle.tsx"]').first())
      await d.wait(1500)
      await d.shot?.('3-opens-on-file-side')
      await d.drag(tab('src/components/ModeToggle.tsx'), d.page.locator('[data-group]').first(), { middle: true })
      await d.wait(1500)
      await d.shot?.('4-dragged-across')
      await d.moveTo(tab('src/theme.ts'))
      await d.page.mouse.click(...Object.values(await center(tab('src/theme.ts'))), { button: 'right' })
      await d.wait(900)
      await d.click(item('Close all tabs'))
      await d.wait(1500)
      await d.shot?.('5-closed-all')
    }),

  // The title bar's pane toggles (Threads, Analytics, Terminal, Details) and the x on each pane. Screenshots only.
  'pane-toggles': () =>
    record('pane-toggles', { script: 'projects.json', opts: { noGif: true } }, async (d) => {
      await d.wait(600)
      await d.click(d.side('Trip checkout'))
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Add Apple Pay to checkout: a button in the web app, and an endpoint in the API for the payment intent.', 2)
      await d.page.keyboard.press('Enter')
      await d.wait(5000)
      await d.shot?.('project')
      await d.click(d.side('Apple Pay button'))
      await d.wait(4000)
      await d.shot?.('workspace')
      // Terminal folds the terminal and leaves Details open; with Details closed, it opens both.
      await d.click(d.page.getByTestId('toggle-terminal'))
      await d.wait(800)
      await d.shot?.('terminal-folded')
      await d.click(d.page.getByTestId('toggle-right'))
      await d.wait(800)
      await d.click(d.page.getByTestId('toggle-terminal'))
      await d.wait(1500)
      await d.shot?.('terminal-shown')
    }),

  // A Markdown file's diff opens as the rendered document: changed blocks in green, removed ones in red.
  // A comment goes on a rendered block; Code shows the source, and code diffs keep their syntax colors.
  'markdown-diff': () =>
    record('markdown-diff', { script: 'markdown-diff.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Document Apple Pay in the checkout doc and add the button')
      await d.page.getByText('Documented Apple Pay', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1200)
      d.startGif()
      await d.click(d.page.getByText('checkout.md').last())
      await d.page.getByText('Loading preview…').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
      await d.wait(1800)
      await d.shot?.('1-preview')
      const block = d.page.locator('[data-find]').filter({ hasText: 'Apple Pay, on Safari' }).first()
      await d.moveTo(block)
      await d.wait(500)
      await d.click(block.locator('xpath=preceding-sibling::button[1]'))
      await d.wait(500)
      await d.type('Say which iOS version Apple Pay needs here.', 30)
      await d.wait(500)
      await d.shot?.('2-commenting')
      await d.page.keyboard.press('ControlOrMeta+Enter')
      await d.wait(1500)
      await d.shot?.('3-queued')
      await d.click(d.page.getByRole('button', { name: 'Code', exact: true }))
      await d.wait(1800)
      await d.shot?.('4-code')
      await d.click(d.page.getByText('CartSummary.tsx').last())
      await d.wait(2200)
      await d.shot?.('5-tsx-diff')
      await d.click(d.page.getByText('checkout.md').last())
      await d.click(d.page.getByRole('button', { name: 'Preview', exact: true }))
      await d.wait(1500)
    }),

  // Edit a changed file right from its diff: the tab saves on its own, and when the agent edits the same
  // file the editor takes its change.
  'file-editing': () =>
    record('file-editing', { script: 'file-editing.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Document Apple Pay in the checkout doc and add the button')
      await d.page.getByText('Documented Apple Pay', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1200)
      d.startGif()
      await d.click(d.page.getByText('CartSummary.tsx').last())
      await d.wait(1500)
      await d.shot?.('1-diff')
      await d.click(d.page.getByTestId('diff-edit'))
      const editor = d.page.getByTestId('file-editor')
      await editor.waitFor({ timeout: 10_000 })
      await d.wait(1200)
      await d.shot?.('2-editor')
      const word = editor.locator('.cm-line').filter({ hasText: 'Total:' }).first()
      await d.click(word)
      // Home goes to where the line's text starts, which is "Total:".
      await d.page.keyboard.press('End')
      await d.page.keyboard.press('Home')
      await d.wait(300)
      await d.type('Trip t', 90)
      await d.page.keyboard.press('Delete')
      await d.page.getByTestId('file-save-status').filter({ hasText: 'Saved' }).waitFor({ timeout: 10_000 })
      await d.wait(1200)
      await d.shot?.('3-saved')
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Shorten the button label to just Apple Pay', 26)
      await d.page.keyboard.press('Enter')
      await editor.locator('.cm-line').filter({ hasText: '>Apple Pay</button>' }).first().waitFor({ timeout: 20_000 })
      await d.wait(1800)
      await d.shot?.('4-agent-edit')
      await d.click(d.page.getByTestId('file-edit-done'))
      await d.wait(600)
      await d.click(d.page.getByText('CartSummary.tsx').last())
      await d.wait(1800)
      await d.shot?.('5-diff-after')
    }),

  // Screenshots only: the agent changes a file while it has unsaved edits, and the editor asks which to keep.
  'file-editing-conflict': () =>
    record('file-editing-conflict', { script: 'file-editing.json', opts: { noGif: true } }, async (d) => {
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Document Apple Pay in the checkout doc and add the button')
      await d.page.getByText('Documented Apple Pay', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByText('CartSummary.tsx').last())
      await d.click(d.page.getByTestId('diff-edit'))
      const editor = d.page.getByTestId('file-editor')
      await editor.waitFor({ timeout: 10_000 })
      const file = execFileSync('find', [join(WORK, 'file-editing-conflict'), '-path', '*/src/components/CartSummary.tsx', '-not', '-path', '*/code/*'], { encoding: 'utf8' }).trim().split('\n')[0]
      await d.click(editor.locator('.cm-line').filter({ hasText: 'Total:' }).first())
      await d.page.keyboard.press('End')
      // Hold the auto save off for a moment by writing the disk at once, as an agent edit would land.
      await d.page.keyboard.type(' // mine')
      writeFileSync(file, readFileSync(file, 'utf8').replace('Pay with Apple Pay', 'Apple Pay'))
      await d.page.getByTestId('file-conflict').waitFor({ timeout: 10_000 })
      await d.wait(400)
      await d.shot?.('conflict')
      await d.click(d.page.getByTestId('file-conflict-mine'))
      await d.page.getByTestId('file-save-status').filter({ hasText: 'Saved' }).waitFor({ timeout: 10_000 })
      const saved = readFileSync(file, 'utf8')
      if (!saved.includes('// mine') || saved.includes('>Apple Pay<')) throw new Error(`Keep mine did not save: ${saved}`)
      await d.shot?.('kept-mine')
    }),

  // A ```mermaid block in a Markdown diff draws as its diagram: the old one in red, the new one in green.
  'mermaid-diff': () =>
    record('mermaid-diff', { script: 'markdown-diff.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Document Apple Pay in the checkout doc and add the button')
      await d.page.getByText('Documented Apple Pay', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByText('checkout.md').last())
      await d.page.locator('.mermaid-diagram svg').nth(1).waitFor({ timeout: 15_000 })
      await d.wait(600)
      d.startGif()
      const diagram = d.page.locator('.mermaid-diagram').nth(1)
      await diagram.scrollIntoViewIfNeeded()
      await d.wait(1800)
      await d.shot?.('1-mermaid-diff')
      // `has` is matched inside each block, so pick the second diagram block, not the second diagram.
      const block = d.page.locator('[data-find]').filter({ has: d.page.locator('.mermaid-diagram') }).nth(1)
      await d.moveTo(block)
      await d.wait(500)
      await d.click(block.locator('xpath=preceding-sibling::button[1]'))
      await d.wait(400)
      await d.type('Show what happens when the order fails.', 30)
      await d.wait(500)
      await d.page.keyboard.press('ControlOrMeta+Enter')
      await d.wait(1500)
      await d.shot?.('2-mermaid-comment')
    }),

  // A GitHub-style review: AI drafts comments with suggested changes into your review, you edit one,
  // see them on their lines, then submit the review with Request changes.
  'ai-review': () =>
    record('ai-review', { script: 'ai-review.json', gh: 'ai-review-gh.json', settings: { reviews: { syncViewed: false } }, opts: { fps: 6 } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      // The PR shows up on the next poll; Review mode opens on the Review tab.
      await d.page.getByRole('button', { name: 'Review', exact: true }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByRole('button', { name: 'Review', exact: true }).first())
      await d.page.getByText('Draft review comments').first().waitFor({ timeout: 40_000 })
      await d.wait(800)
      d.startGif()
      await d.wait(400)
      await d.shot?.('1-start')
      await d.click(d.page.getByRole('button', { name: 'Start', exact: true }).first())
      await d.page.getByText(/Drafted 3 comments/).waitFor({ timeout: 40_000 })
      await d.wait(1100)
      await d.shot?.('2-drafted')
      // Edit the AI's wording; the suggested change has its own box.
      const second = d.page.getByTestId('review-draft').nth(1)
      await d.moveTo(second)
      await d.wait(400)
      await d.click(second.getByRole('button', { name: 'Edit', exact: true }))
      await d.wait(500)
      const box = second.locator('textarea').first()
      await box.press('ControlOrMeta+a')
      await d.type('Nit: format these like the total.', 14)
      await d.wait(600)
      await d.shot?.('3-editing')
      await d.page.keyboard.press('ControlOrMeta+Enter')
      await d.wait(1000)
      // The drafts sit on their lines in the diff, suggested change and all.
      await d.click(d.page.getByTestId('review-draft').first().getByRole('button', { name: /CartSummary\.tsx:3/ }))
      await d.wait(1400)
      await d.shot?.('4-in-diff')
      await d.click(d.page.getByRole('radio', { name: 'Request changes' }))
      await d.wait(300)
      await d.shot?.('5-ready')
      await d.click(d.page.getByRole('button', { name: 'Submit review to GitHub' }))
      await d.page.getByText('Review posted to GitHub.').waitFor({ timeout: 15_000 })
      await d.wait(900)
      await d.shot?.('6-posted')
    }),

  // AI drafts read as one-line tl;drs in the Review tab; Go through in diff walks them on their code, one by one.
  'review-walkthrough': () =>
    record('review-walkthrough', { script: 'ai-review.json', gh: 'ai-review-gh.json', settings: { reviews: { syncViewed: false } } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.page.getByRole('button', { name: 'Review', exact: true }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByRole('button', { name: 'Review', exact: true }).first())
      await d.page.getByText('Draft review comments').first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByRole('button', { name: 'Start', exact: true }).first())
      await d.page.getByText(/Drafted 3 comments/).waitFor({ timeout: 40_000 })
      await d.wait(800)
      d.startGif()
      await d.moveTo(d.page.getByTestId('draft-tldr').first())
      await d.wait(1600)
      await d.shot?.('1-tldrs')
      await d.click(d.page.getByRole('button', { name: 'Go through in diff' }))
      await d.wait(1800)
      await d.shot?.('2-first')
      // Each draft in the diff has its own Previous / Next; use the one on the current draft.
      const nav = (n) => d.page.getByTestId('draft-nav').filter({ hasText: `Draft ${n} of 3` }).first()
      for (const n of [1, 2]) {
        await d.click(nav(n).getByRole('button', { name: /Next/ }))
        await d.wait(1800)
      }
      await d.shot?.('3-last')
      await d.click(nav(3).getByRole('button', { name: /Ready to submit/ }))
      await d.wait(1800)
      await d.shot?.('4-ready')
    }),

  // PR feedback goes to the message box as chips, to send with a note; the comment list reads it in the
  // app and ignores a bot for the repo.
  'pr-comments': () =>
    record('pr-comments', { script: 'pr-comments.json', gh: 'pr-comments-gh.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      const address = d.page.getByRole('button', { name: /Address \d+ comments/ }).first()
      await address.waitFor({ timeout: 40_000 })
      await d.wait(800)
      d.startGif()
      await d.click(d.page.getByTitle('More PR actions').first())
      await d.click(d.page.getByRole('button', { name: /Show comments/ }).first())
      const list = d.page.getByTestId('pr-comments-viewer')
      await list.waitFor()
      await d.wait(1400)
      await d.shot?.('1-list')
      const bot = list.getByText('@trail-ci[bot]', { exact: true }).first()
      await d.moveTo(bot)
      await d.wait(500)
      await d.click(list.getByRole('button', { name: /Ignore @trail-ci/ }).first())
      await d.wait(1400)
      await d.shot?.('2-ignored')
      await d.page.keyboard.press('Escape')
      await d.wait(500)
      await d.click(d.page.getByRole('button', { name: /Address 2 comments/ }).first())
      await d.page.getByTestId('pr-comment-chips').waitFor()
      await d.wait(1000)
      await d.shot?.('3-chips')
      await d.click(d.page.getByTestId('composer-input').first())
      await d.type('Leave the Checkout promo field for a follow-up PR.', 24)
      await d.wait(500)
      await d.page.keyboard.press('Enter')
      await d.page.getByText('Done:', { exact: false }).first().waitFor({ timeout: 30_000 })
      await d.wait(2200)
      await d.shot?.('4-sent')
    }),

  // A PR review opened in a project: AI drafts follow the project's memory, and what you change in
  // them before submitting comes back to that memory as review lessons.
  // A line comment on a coworker's PR: Markdown as you type, and Suggest change opens the lines in a box
  // to edit, previewed as a diff. In the review it reads like GitHub: the old line red, the suggestion green.
  'suggest-change': () =>
    record('suggest-change', { script: 'ai-review.json', gh: 'ai-review-gh.json', settings: { reviews: { syncViewed: false } } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Add a promo code to the cart summary')
      await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.page.getByRole('button', { name: 'Review', exact: true }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByRole('button', { name: 'Review', exact: true }).first())
      await d.page.getByText('Draft review comments').first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByRole('button', { name: /^Files/ }).first())
      await d.click(d.page.getByText('CartSummary.tsx').last())
      const row = d.page.locator('tr').filter({ hasText: "promo == 'TRAIL10'" }).first()
      await row.waitFor({ timeout: 20_000 })
      await d.wait(800)
      d.startGif()
      await d.click(row.locator('td[title^="Comment on this line"]').first())
      await d.wait(600)
      await d.type('Use `===` here, so a number never matches the code.', 26)
      await d.wait(500)
      await d.click(d.page.getByRole('button', { name: /Suggest change/ }))
      await d.wait(900)
      await d.shot?.('1-suggestion-block')
      // Rewrite the suggested line in its own box; the preview below follows.
      const lines = d.page.getByTestId('suggestion-editor').locator('textarea').first()
      await d.click(lines)
      await lines.press('ControlOrMeta+a')
      await d.type("  const discount = promo === 'TRAIL10' ? subtotal * 0.1 : 0", 18)
      await d.wait(900)
      await d.shot?.('2-edited')
      await d.page.keyboard.press('ControlOrMeta+Enter')
      await d.page.getByTestId('suggestion').first().waitFor({ timeout: 10_000 })
      await d.wait(600)
      await d.moveTo(d.page.getByTestId('suggestion').first())
      await d.wait(2400)
      await d.shot?.('3-in-review')
    }),

  'review-memory': () =>
    record(
      'review-memory',
      {
        script: 'review-memory.json',
        gh: 'review-memory-gh.json',
        settings: { reviews: { syncViewed: false } },
        opts: { fps: 6 },
        memory: {
          'groups/Trip_checkout.md':
            '# Trip checkout\n\nCheckout rework across trailhead-web and trailhead-api.\n\n## Conventions\n- Money is shown with `formatPrice` (src/lib/money.ts), never with template strings.\n\n## Review lessons\nWhat the person changed in AI-drafted review comments. AI reviews follow these.\n\n- Start style-only comments with "Nit:". (2026-11-28)\n'
        }
      },
      async (d) => {
        await d.wait(500)
        await d.menu('toggle-terminal')
        await startWorkspace(d, 'Add a promo code to the cart summary')
        await d.page.getByText('Added a ', { exact: false }).first().waitFor({ timeout: 40_000 })
        await d.page.getByRole('button', { name: 'Review', exact: true }).first().waitFor({ timeout: 40_000 })
        await d.click(d.page.getByRole('button', { name: 'Review', exact: true }).first())
        await d.page.getByTestId('review-memory').first().waitFor({ timeout: 40_000 })
        await d.wait(800)
        d.startGif()
        await d.wait(400)
        await d.shot?.('1-repo-memory')
        // Open the review in the project: its memory, review lessons and all, now guides the AI.
        await d.click(d.page.getByTestId('review-project').first())
        await d.wait(700)
        await d.shot?.('2-pick-project')
        await d.click(d.page.getByRole('button', { name: 'Trip checkout' }).last())
        await d.page.getByTestId('review-memory').getByText('Trip checkout project').first().waitFor({ timeout: 10_000 })
        await d.wait(1200)
        await d.shot?.('3-in-project')
        await d.click(d.page.getByRole('button', { name: 'Start', exact: true }).first())
        await d.page.getByText(/Drafted 4 comments/).waitFor({ timeout: 40_000 })
        await d.wait(1200)
        await d.shot?.('4-drafted')
        // Delete the nit about prop types, and shorten the question about Checkout.
        const nit = d.page.getByTestId('review-draft').filter({ hasText: 'CartSummaryProps' }).first()
        await d.moveTo(nit)
        await d.wait(400)
        await d.click(nit.getByRole('button', { name: 'Delete this comment' }))
        await d.wait(700)
        const q = d.page.getByTestId('review-draft').filter({ hasText: 'Checkout.tsx:7' }).first()
        await d.moveTo(q)
        await d.wait(400)
        await d.click(q.getByRole('button', { name: 'Edit', exact: true }))
        await d.wait(400)
        const box = q.locator('textarea').first()
        await box.press('ControlOrMeta+a')
        await d.type('Is `promo` wired up in a follow-up PR?', 16)
        await d.wait(400)
        await d.page.keyboard.press('ControlOrMeta+Enter')
        await d.wait(800)
        await d.shot?.('5-edited')
        await d.click(d.page.getByRole('button', { name: 'Submit review to GitHub' }))
        await d.page.getByText('Review posted to GitHub.').waitFor({ timeout: 15_000 })
        await d.page.getByText(/Saved 2 review lessons/).waitFor({ timeout: 15_000 })
        await d.wait(2200)
        await d.shot?.('6-lessons')
      }
    ),

  // Screenshots only: the PRs page's menu for opening a PR's review in a project.
  'review-in-project-menu': () =>
    record('review-in-project-menu', { gh: 'prs.json', groups: [{ name: 'Search filters', repos: ['api'], icon: 'search', color: 'blue' }], opts: { noGif: true } }, async (d) => {
      await d.wait(600)
      await d.click(d.side('PRs'))
      await d.wait(1800)
      const row = d.page.locator('[id^="pr-"]').filter({ hasText: 'Show trip weather on the itinerary' }).first()
      await d.moveTo(row)
      await d.click(row.getByTestId('pr-open-in-project'))
      await d.wait(700)
      await d.shot?.('prs-open-in-project')
    }),

  // Add pull request… on a project: pick one of yours (or paste a link) and it joins the project; Move to
  // on its row sends it to a thread, another project or back out of projects.
  'add-pr': () =>
    record('add-pr', { gh: 'prs.json', groups: [{ name: 'Faster itineraries', repos: ['api'], icon: 'zap', color: 'amber' }], prep: githubWeb }, async (d) => {
      await d.wait(600)
      d.startGif()
      await d.moveTo(d.side('Trip checkout'))
      await d.side('Trip checkout').click({ button: 'right' })
      await d.wait(700)
      await d.shot?.('1-menu')
      await d.click(d.page.getByText('Add pull request…', { exact: true }).last(), 300)
      const dialog = d.page.getByTestId('add-pr-dialog')
      await dialog.waitFor({ timeout: 10_000 })
      await d.wait(1500)
      await d.shot?.('2-dialog')
      await d.type('weather', 70)
      await d.wait(900)
      await d.shot?.('3-filtered')
      await d.click(dialog.getByText('Show trip weather on the itinerary').first())
      await dialog.waitFor({ state: 'detached', timeout: 30_000 })
      await d.wait(2200)
      await d.shot?.('4-added')
      const row = d.side('Show trip weather on the itinerary')
      await d.moveTo(row)
      await row.click({ button: 'right' })
      await d.wait(600)
      await d.moveTo(d.page.getByText('Move to', { exact: true }).last())
      await d.wait(1600)
      await d.shot?.('5-move-to')
      await d.moveTo(d.page.getByRole('button', { name: 'No thread' }).last(), 400)
      await d.click(d.page.getByRole('button', { name: 'Faster itineraries', exact: true }).last())
      await d.wait(2200)
      await d.shot?.('6-moved')
    }),

  // Reading a change like on GitHub: the Files list as a folder tree, and arrows that show the
  // unchanged lines around a hunk.
  'diff-tools': () =>
    record('diff-tools', { script: 'diff-tools.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Show the promo code in the cart, the theme and the totals doc')
      await d.page.getByText('Added the promo code', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1000)
      d.startGif()
      await d.click(d.page.getByTestId('changes-view-tree'))
      await d.wait(1600)
      await d.shot?.('1-tree')
      await d.click(d.page.getByRole('button', { name: /^components/ }).first())
      await d.wait(900)
      await d.click(d.page.getByRole('button', { name: /^components/ }).first())
      await d.wait(700)
      await d.click(d.page.getByText('checkout.md').last())
      await d.wait(1200)
      await d.click(d.page.getByRole('button', { name: 'Code', exact: true }))
      await d.wait(1400)
      await d.shot?.('2-hunk')
      await d.click(d.page.locator('table').getByRole('button', { name: /^Show / }).first())
      await d.wait(1400)
      await d.click(d.page.locator('table').getByRole('button', { name: /^Show / }).last())
      await d.wait(1600)
      await d.shot?.('3-expanded')
    }),

  // A changed PNG and SVG show before and after; click one to open it full size, flip with the arrow keys.
  'image-diff': () =>
    record('image-diff', { script: 'image-diff.json' }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Swap the hero for the sunset version and recolor the logo')
      await d.page.getByText('Swapped', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.wait(1200)
      d.startGif()
      await d.click(d.page.getByText('hero.png').last())
      await d.page.getByText('Loading image…').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
      await d.wait(1800)
      await d.shot?.('1-png-diff')
      await d.click(d.page.locator('button[title="Open full size"]').last())
      await d.wait(1500)
      await d.shot?.('2-lightbox-after')
      await d.page.keyboard.press('ArrowLeft')
      await d.wait(1200)
      await d.shot?.('3-lightbox-before')
      await d.page.keyboard.press('ArrowRight')
      await d.wait(900)
      await d.page.keyboard.press('Escape')
      await d.wait(600)
      await d.click(d.page.getByText('logo.svg').last())
      await d.wait(1800)
      await d.shot?.('4-svg-diff')
      await d.click(d.page.getByRole('button', { name: 'Code', exact: true }))
      await d.wait(1800)
      await d.shot?.('5-svg-code')
      await d.click(d.page.getByRole('button', { name: 'Preview', exact: true }))
      await d.wait(1200)
    }),

  // A Markdown file opened from All files reads as the rendered document. Screenshots only.
  'markdown-file': () =>
    record('markdown-file', { script: 'markdown-diff.json', opts: { noGif: true } }, async (d) => {
      await d.wait(500)
      await d.menu('toggle-terminal')
      await startWorkspace(d, 'Document Apple Pay in the checkout doc and add the button')
      await d.page.getByText('Documented Apple Pay', { exact: false }).first().waitFor({ timeout: 40_000 })
      await d.click(d.page.getByText('More', { exact: true }).first())
      await d.click(d.page.getByText('All files', { exact: true }).first())
      await d.wait(600)
      await d.click(d.page.getByText('docs', { exact: true }).last())
      await d.wait(400)
      await d.click(d.page.getByText('checkout.md', { exact: true }).last())
      await d.wait(1500)
      await d.shot?.('6-file-preview')
      await d.click(d.page.getByRole('button', { name: 'Code', exact: true }))
      await d.wait(800)
      await d.shot?.('7-file-code')
    }),

  // Two workspaces from the + on each repo, agents working in parallel, then side by side.
  'parallel-workspaces': () =>
    record('parallel-workspaces', { script: 'workspaces.json' }, async (d) => {
      const plus = (repo) => d.side(repo).locator('xpath=ancestor::*[.//button[@title="New workspace"]][1]').locator('button[title="New workspace"]').first()
      await d.wait(500)
      await d.moveTo(d.side('trailhead-web'))
      await d.click(plus('trailhead-web'))
      await d.wait(900)
      await d.menu('toggle-terminal')
      await d.click(d.page.getByTestId('new-workspace-input').first())
      await d.type('Add a dark mode toggle to the header', 26)
      await d.page.keyboard.press('Enter')
      await d.wait(1800)
      await d.moveTo(d.side('trailhead-api'))
      await d.click(plus('trailhead-api'))
      await d.wait(900)
      await d.click(d.page.getByTestId('new-workspace-input').first())
      await d.type('Fix the flaky orders test', 26)
      await d.page.keyboard.press('Enter')
      await d.wait(600)
      await d.menu('toggle-right')
      await d.wait(400)
      await d.menu('split-right')
      await d.wait(1200)
      await d.click(d.page.getByText('Dark mode toggle', { exact: true }).last())
      await d.wait(4000)
      await d.shot?.('split-after')
      await d.wait(6000)
    })
}

;(async () => {
  const wanted = process.argv.slice(2)
  for (const [name, run] of Object.entries(scenes)) if (!wanted.length || wanted.includes(name)) await run()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
