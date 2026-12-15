/**
 * Run in terminal: commands Claude suggests in a chat run in the workspace terminal when the person
 * clicks Run, and only those runs have their output sent back. Pure helpers live here so they can be
 * tested: spotting a command in a code block, the wrapper typed into the shell, the marker parser,
 * cleaning ANSI codes and trimming long output.
 */

/** Code block languages that are shell commands. */
const SHELL_LANGS = new Set(['bash', 'sh', 'zsh', 'shell', 'console', 'shellsession', 'terminal', 'fish', 'powershell', 'pwsh', 'ps1', 'ps'])

/** Programs whose name at the start of an untagged block makes it a command. */
const COMMON_PROGRAMS = new Set(
  (
    'npm npx pnpm yarn bun bunx node deno git gh cd ls ll cat echo printf mkdir rm rmdir cp mv touch chmod chown ln pwd ' +
    'grep rg find fd sed awk head tail wc sort uniq xargs curl wget brew apt apt-get dnf yum pacman pip pip3 pipx python python3 ' +
    'uv poetry cargo rustc go make cmake docker docker-compose podman kubectl helm terraform tofu aws gcloud az ssh scp rsync tar ' +
    'unzip zip open code sudo export source env which kill pkill ps lsof jq tree du df vitest jest pytest ruby bundle rails gem ' +
    'mvn gradle ./gradlew dotnet swift xcodebuild flutter dart composer php claude'
  ).split(' ')
)

export interface DetectedCommand {
  /** The command to type, with `$ ` prompts removed. */
  command: string
}

/**
 * The command a code block holds, or null when it isn't one. Tagged shell blocks always are
 * (for `console` blocks only the `$ ` lines, the rest is sample output); untagged blocks are when
 * every line starts with `$ ` or the first line starts with a well-known program.
 */
export function detectCommand(lang: string | undefined, text: string): DetectedCommand | null {
  const body = text.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  if (!body.trim()) return null
  const l = (lang ?? '').trim().toLowerCase()
  const lines = body.split('\n')
  const prompted = lines.filter((x) => /^\s*[$%]( |$)/.test(x))
  const unprompt = (x: string) => x.replace(/^\s*[$%] ?/, '')
  if (l && SHELL_LANGS.has(l)) {
    // console/shellsession blocks mix prompts and output: keep the prompted lines (plus `\` continuations).
    if ((l === 'console' || l === 'shellsession' || l === 'terminal') && prompted.length) return finish(promptedLines(lines))
    if (prompted.length && prompted.length === lines.filter((x) => x.trim()).length) return finish(lines.map(unprompt))
    if (prompted.length) return finish(promptedLines(lines))
    return finish(lines)
  }
  // Any other language (js, json, diff, text, …) is code or output, not a command.
  if (l) return null
  // Untagged: a `$ ` prompt on the first line, or a well-known program to start.
  const first = lines.find((x) => x.trim())!.trim()
  if (/^[$%] /.test(first)) return finish(promptedLines(lines))
  const word = first.split(/\s+/)[0]
  if (lines.length > 12) return null
  if (COMMON_PROGRAMS.has(word) || /^\.{1,2}\/[\w./-]+$/.test(word)) return finish(lines)
  return null
}

/** Lines after a `$ ` prompt, and lines continuing one with a trailing backslash. */
function promptedLines(lines: string[]): string[] {
  const out: string[] = []
  let cont = false
  for (const x of lines) {
    const m = x.match(/^\s*[$%] ?(.*)$/)
    if (m && /^\s*[$%]( |$)/.test(x)) {
      out.push(m[1])
      cont = /\\$/.test(m[1])
    } else if (cont) {
      out.push(x)
      cont = /\\$/.test(x)
    }
  }
  return out
}

function finish(lines: string[]): DetectedCommand | null {
  const command = lines.join('\n').replace(/^\n+|\n+$/g, '')
  return command.trim() ? { command } : null
}

/** A short stable key for a command, so a code block can find its runs. */
export function commandKey(command: string): string {
  let h = 5381
  for (let i = 0; i < command.length; i++) h = ((h << 5) + h + command.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

// ---- The wrapper typed into the shell ----

export type ShellKind = 'posix' | 'fish' | 'powershell'

/** Which wrapper a shell takes, from its path. */
export function shellKindOf(shellPath: string): ShellKind {
  const name = shellPath.split(/[\\/]/).pop()!.toLowerCase().replace(/\.exe$/, '')
  if (name === 'fish') return 'fish'
  if (name === 'pwsh' || name === 'powershell') return 'powershell'
  return 'posix'
}

/** Env var set in every workspace terminal: the folder run scripts are written to, so the typed line stays short. */
export const RUNS_ENV = 'CHOO_CHOO_RUNS'

/** The OSC marker id. Unknown OSC sequences are ignored by xterm, so they never show. */
export const MARK = '7770'
const ESC = '\x1b'
const BEL = '\x07'
export const startMark = (nonce: string) => `${ESC}]${MARK};choo;start;${nonce}${BEL}`
export const endMark = (nonce: string, code: number | string) => `${ESC}]${MARK};choo;end;${nonce};${code}${BEL}`

const posixQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`
const NONCE = /^[a-z0-9]+$/i

/**
 * The script the shell sources for one run, its file name in the runs folder, and the line typed
 * into the terminal to source it (through the `CHOO_CHOO_RUNS` env var the terminal starts with).
 * The script prints a "Claude" label and the command, then the start marker, runs the command in
 * the current shell (so `cd` and exports stick), then prints the end marker with the exit code.
 * Escape bytes only come from printf at run time, never from the typed text, so the shell echoing
 * the line can't fake a marker.
 */
export function wrapCommand(command: string, nonce: string, kind: ShellKind): { script: string; typed: string; file: string } {
  if (!NONCE.test(nonce)) throw new Error('Bad run id')
  const label = command.split('\n')
  if (kind === 'powershell') {
    const e = '[char]27'
    const b = '[char]7'
    const show = label.map((x, i) => `Write-Host ${psQuote((i ? '  ' : '') + x)} -ForegroundColor DarkGray`).join('\n')
    const script = [
      `Write-Host -NoNewline ("$(${e})[7;35m Claude $(${e})[0m ")`,
      show,
      `[Console]::Write("$(${e})]${MARK};choo;start;${nonce}$(${b})")`,
      `$global:LASTEXITCODE = 0`,
      command,
      `$__chooOk = $?`,
      `$__chooCode = if ($global:LASTEXITCODE) { $global:LASTEXITCODE } elseif ($__chooOk) { 0 } else { 1 }`,
      `[Console]::Write("$(${e})]${MARK};choo;end;${nonce};$__chooCode$(${b})")`,
      ''
    ].join('\n')
    return { script, file: `${nonce}.ps1`, typed: ` Invoke-Expression (Get-Content -Raw "$env:${RUNS_ENV}\\${nonce}.ps1")\r` }
  }
  // The first line gets the label; any further lines print dimmed under it.
  const rest = label.slice(1).map((x) => posixQuote('  ' + x))
  const showLines = [
    `printf '\\033[7;35m Claude \\033[0m \\033[2m%s\\033[0m\\n' ${posixQuote(label[0])}`,
    ...(rest.length ? [`printf '\\033[2m%s\\033[0m\\n' ${rest.join(' ')}`] : [])
  ].join('\n')
  const start = `printf '\\033]${MARK};choo;start;${nonce}\\007'`
  if (kind === 'fish') {
    const script = [showLines, start, command, `printf '\\033]${MARK};choo;end;${nonce};%s\\007' $status`, ''].join('\n')
    return { script, file: `${nonce}.sh`, typed: ` source "$${RUNS_ENV}/${nonce}.sh"\r` }
  }
  const script = [showLines, start, command, `printf '\\033]${MARK};choo;end;${nonce};%s\\007' "$?"`, ''].join('\n')
  return { script, file: `${nonce}.sh`, typed: ` . "$${RUNS_ENV}/${nonce}.sh"\r` }
}

// ---- Reading the markers out of the terminal stream ----

export type CaptureEvent = { kind: 'start' } | { kind: 'output'; data: string } | { kind: 'end'; exitCode: number }

/**
 * Finds one run's markers in a pty stream that arrives in arbitrary chunks. Text before the start
 * marker and after the end marker is ignored; markers with another nonce are ignored too.
 */
export class CaptureParser {
  private carry = ''
  started = false
  ended = false

  constructor(private nonce: string) {}

  push(chunk: string): CaptureEvent[] {
    if (this.ended) return []
    const out: CaptureEvent[] = []
    let s = this.carry + chunk
    this.carry = ''
    while (s) {
      const want = this.started ? `${ESC}]${MARK};choo;end;${this.nonce};` : startMark(this.nonce)
      const at = s.indexOf(want)
      if (at < 0) {
        // Keep a possible partial marker at the end for the next chunk.
        const keep = partialTail(s, want)
        if (this.started && s.length - keep > 0) out.push({ kind: 'output', data: s.slice(0, s.length - keep) })
        this.carry = s.slice(s.length - keep)
        return out
      }
      if (!this.started) {
        this.started = true
        out.push({ kind: 'start' })
        s = s.slice(at + want.length)
        continue
      }
      const bel = s.indexOf(BEL, at + want.length)
      if (bel < 0) {
        if (at > 0) out.push({ kind: 'output', data: s.slice(0, at) })
        this.carry = s.slice(at)
        return out
      }
      if (at > 0) out.push({ kind: 'output', data: s.slice(0, at) })
      const code = parseInt(s.slice(at + want.length, bel), 10)
      this.ended = true
      out.push({ kind: 'end', exitCode: Number.isFinite(code) ? code : 1 })
      return out
    }
    return out
  }
}

/** How many characters at the end of `s` could be the start of `marker`. */
function partialTail(s: string, marker: string): number {
  for (let n = Math.min(s.length, marker.length - 1); n > 0; n--) if (marker.startsWith(s.slice(-n))) return n
  return 0
}

// ---- Cleaning and trimming the output ----

/** Removes ANSI/VT escape sequences (colors, cursor moves, OSC titles and links). */
export function stripAnsi(s: string): string {
  return s
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '') // OSC ... BEL or ST
    .replace(/\x1b[P^_][\s\S]*?\x1b\\/g, '') // DCS, PM, APC
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '') // CSI
    .replace(/\x1b[@-Z\\-_]/g, '') // other two-byte escapes
    .replace(/\x1b./g, '')
    .replace(/[\x00-\x07\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f]/g, '')
}

/**
 * Terminal output as plain text: ANSI codes gone, CRLF to LF, and a line redrawn with `\r`
 * (progress bars, spinners) keeps only its last version, and backspaces move left.
 */
export function cleanOutput(raw: string): string {
  const s = stripAnsi(raw.replace(/\r\n/g, '\n'))
  return s
    .split('\n')
    .map((line) => {
      // Draw the line as a terminal would: \r goes back to column 0, \b one column left, text overwrites.
      const cells: string[] = []
      let col = 0
      for (const ch of line) {
        if (ch === '\r') col = 0
        else if (ch === '\b') col = Math.max(0, col - 1)
        else cells[col++] = ch
      }
      return Array.from(cells, (c) => c ?? ' ').join('').replace(/\s+$/, '')
    })
    .join('\n')
    .replace(/^\n+|\n+$/g, '')
}

/** Keeps the first and last lines of long output and says how much was cut. */
export function truncateOutput(text: string, opts: { maxChars?: number; headLines?: number; tailLines?: number } = {}): { text: string; cutLines: number; cutChars: number } {
  const maxChars = opts.maxChars ?? 12_000
  const headLines = opts.headLines ?? 60
  const tailLines = opts.tailLines ?? 120
  const lines = text.split('\n')
  if (text.length <= maxChars && lines.length <= headLines + tailLines) return { text, cutLines: 0, cutChars: 0 }
  let head = lines.slice(0, headLines)
  let tail = lines.slice(Math.max(headLines, lines.length - tailLines))
  // Very long lines: trim by characters too, a third at the head and the rest at the tail.
  const clip = (arr: string[], budget: number, fromEnd: boolean) => {
    const joined = arr.join('\n')
    if (joined.length <= budget) return arr
    return (fromEnd ? joined.slice(joined.length - budget) : joined.slice(0, budget)).split('\n')
  }
  head = clip(head, Math.floor(maxChars / 3), false)
  tail = clip(tail, maxChars - head.join('\n').length, true)
  const kept = head.join('\n').length + tail.join('\n').length
  const cutLines = Math.max(0, lines.length - head.length - tail.length)
  const cutChars = Math.max(0, text.length - kept)
  const note = `… ${cutLines ? `${cutLines} line${cutLines === 1 ? '' : 's'}` : `${cutChars} characters`} cut …`
  return { text: `${head.join('\n')}\n${note}\n${tail.join('\n')}`, cutLines, cutChars }
}

/**
 * Bounded buffer for a run that may print for hours (a dev server): keeps the first `headMax`
 * characters and a rolling tail of `tailMax`, and counts what fell out of the middle.
 */
export class HeadTail {
  head = ''
  tail = ''
  dropped = 0
  constructor(
    private headMax = 64 * 1024,
    private tailMax = 192 * 1024
  ) {}
  push(s: string) {
    if (this.head.length < this.headMax) {
      const room = this.headMax - this.head.length
      this.head += s.slice(0, room)
      s = s.slice(room)
    }
    if (!s) return
    this.tail += s
    if (this.tail.length > this.tailMax) {
      this.dropped += this.tail.length - this.tailMax
      this.tail = this.tail.slice(-this.tailMax)
    }
  }
  text(): string {
    return this.dropped ? `${this.head}\n… output cut …\n${this.tail}` : this.head + this.tail
  }
}

export type RunEnd = 'exit' | 'interrupted' | 'detached' | 'closed'

/**
 * Drops the shell's prompt from the end of a capture. After Ctrl-C (or when the terminal closes)
 * there's no end marker, so the capture runs on until the shell has printed its next prompt.
 * `prompt` is the terminal's last line from just before the run was typed.
 */
export function dropTrailingPrompt(text: string, prompt: string | undefined): string {
  const p = cleanOutput(prompt ?? '').trim()
  if (!p) return text
  const lines = text.split('\n')
  while (lines.length && (lines[lines.length - 1].trim() === '' || lines[lines.length - 1].trim().startsWith(p))) lines.pop()
  return lines.join('\n')
}

/** The message sent back to Claude when a run ends. */
export function resultMessage(command: string, raw: string, end: RunEnd, exitCode: number | null, prompt?: string): string {
  const cleaned = end === 'exit' ? cleanOutput(raw) : dropTrailingPrompt(cleanOutput(raw), prompt)
  const { text } = truncateOutput(cleaned)
  const shown = command.includes('\n') ? `\n\`\`\`sh\n${command}\n\`\`\`\n` : ` \`${command.replace(/`/g, "'")}\` `
  const how =
    end === 'exit'
      ? `(exit ${exitCode ?? '?'})`
      : end === 'interrupted'
        ? '(stopped with Ctrl-C)'
        : end === 'detached'
          ? '(still running; this is the output so far)'
          : '(the terminal closed before it finished)'
  const lead = command.includes('\n') ? `I ran this in the terminal ${how}:${shown}` : `I ran${shown}in the terminal ${how}:`
  const fence = text.includes('```') ? '~~~~' : '```'
  return `${lead}\n\n${fence}\n${text || '(no output)'}\n${fence}`
}
