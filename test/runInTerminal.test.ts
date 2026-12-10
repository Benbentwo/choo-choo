import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CaptureParser,
  HeadTail,
  cleanOutput,
  dropTrailingPrompt,
  detectCommand,
  endMark,
  resultMessage,
  shellKindOf,
  startMark,
  stripAnsi,
  truncateOutput,
  wrapCommand,
  type CaptureEvent
} from '../src/shared/runInTerminal'

describe('detectCommand', () => {
  it('takes tagged shell blocks', () => {
    for (const lang of ['bash', 'sh', 'zsh', 'shell', 'console', 'Bash']) expect(detectCommand(lang, 'npm test\n')?.command).toBe('npm test')
  })
  it('strips $ prompts', () => {
    expect(detectCommand('bash', '$ npm install\n$ npm test')?.command).toBe('npm install\nnpm test')
    expect(detectCommand(undefined, '$ git status')?.command).toBe('git status')
  })
  it('keeps only prompted lines (and their continuations) in a block mixing prompts and output', () => {
    const block = '$ ls -la \\\n    src\ntotal 8\n-rw-r--r--  1 me  staff  0 a.txt\n$ echo done'
    expect(detectCommand('console', block)?.command).toBe('ls -la \\\n    src\necho done')
  })
  it('keeps multi-line commands and heredocs', () => {
    const cmd = "cat <<'EOF' > notes.txt\nhello\nEOF\nwc -l notes.txt"
    expect(detectCommand('bash', cmd)?.command).toBe(cmd)
  })
  it('takes untagged blocks that start with a well-known program', () => {
    expect(detectCommand(undefined, 'npm run dev')?.command).toBe('npm run dev')
    expect(detectCommand('', 'git checkout -b launch-v2-onboarding')?.command).toBe('git checkout -b launch-v2-onboarding')
    expect(detectCommand(undefined, './scripts/setup.sh --fast')?.command).toBe('./scripts/setup.sh --fast')
  })
  it('skips untagged blocks that are not commands', () => {
    expect(detectCommand(undefined, 'const x = 1')).toBeNull()
    expect(detectCommand(undefined, 'Error: something failed\n  at foo')).toBeNull()
  })
  it('skips other languages even when they look like commands', () => {
    expect(detectCommand('ts', 'npm test')).toBeNull()
    expect(detectCommand('json', '{"a": 1}')).toBeNull()
    expect(detectCommand('diff', '- a\n+ b')).toBeNull()
    expect(detectCommand('text', 'git status')).toBeNull()
  })
  it('skips empty blocks', () => {
    expect(detectCommand('bash', '\n\n')).toBeNull()
  })
})

describe('shellKindOf', () => {
  it('reads the shell from its path', () => {
    expect(shellKindOf('/bin/zsh')).toBe('posix')
    expect(shellKindOf('/usr/local/bin/bash')).toBe('posix')
    expect(shellKindOf('/opt/homebrew/bin/fish')).toBe('fish')
    expect(shellKindOf('C:\\Program Files\\PowerShell\\7\\pwsh.exe')).toBe('powershell')
    expect(shellKindOf('powershell.exe')).toBe('powershell')
  })
})

describe('wrapCommand', () => {
  it('types only a short source line, with no escape bytes in it', () => {
    const { typed, script, file } = wrapCommand("echo 'it''s'", 'abc', 'posix')
    expect(file).toBe('abc.sh')
    expect(typed).toBe(' . "$CHOO_CHOO_RUNS/abc.sh"\r')
    expect(typed).not.toContain('\x1b')
    expect(script).not.toContain('\x1b')
    expect(script).toContain('Claude')
  })
  it('uses source and $status for fish, and Invoke-Expression for PowerShell', () => {
    expect(wrapCommand('ls', 'n', 'fish').typed).toBe(' source "$CHOO_CHOO_RUNS/n.sh"\r')
    expect(wrapCommand('ls', 'n', 'fish').script).toContain('$status')
    const ps = wrapCommand('dir', 'n', 'powershell')
    expect(ps.file).toBe('n.ps1')
    expect(ps.typed).toBe(' Invoke-Expression (Get-Content -Raw "$env:CHOO_CHOO_RUNS\\n.ps1")\r')
    expect(ps.script).toContain('LASTEXITCODE')
  })
  it('refuses a run id that would need quoting', () => {
    expect(() => wrapCommand('ls', 'a"; rm -rf /', 'posix')).toThrow()
  })

  // The real thing in a real POSIX shell: markers, output, exit code, and `cd` that sticks.
  it.skipIf(process.platform === 'win32')('runs in a POSIX shell and reports output and exit status', () => {
    const dir = mkdtempSync(join(tmpdir(), 'choo-run-test-'))
    const path = join(dir, 'run.sh')
    const cmd = "cd /\necho \"it's $((1 + 1))\"\nprintf 'no newline'\nfalse"
    const { script } = wrapCommand(cmd, 'n1', 'posix')
    writeFileSync(path, script)
    let out = ''
    try {
      out = execFileSync('/bin/sh', ['-c', `. '${path}'; pwd`], { encoding: 'utf8' })
    } catch (e) {
      out = (e as { stdout: string }).stdout
    }
    const p = new CaptureParser('n1')
    const events = p.push(out)
    const body = events.filter((e): e is Extract<CaptureEvent, { kind: 'output' }> => e.kind === 'output').map((e) => e.data).join('')
    expect(body).toBe("it's 2\nno newline")
    expect(events.at(-1)).toEqual({ kind: 'end', exitCode: 1 })
    // The label printed before the start marker, and the `cd /` stuck for what ran after.
    expect(out.indexOf('Claude')).toBeLessThan(out.indexOf(startMark('n1')))
    expect(out.trim().endsWith('/')).toBe(true)
  })
})

describe('CaptureParser', () => {
  const collect = (p: CaptureParser, chunks: string[]) => chunks.flatMap((c) => p.push(c))
  const text = (ev: CaptureEvent[]) => ev.map((e) => (e.kind === 'output' ? e.data : '')).join('')

  it('captures only between this run’s markers', () => {
    const p = new CaptureParser('n1')
    const ev = collect(p, [`prompt$ . run.sh\r\nlabel\r\n${startMark('n1')}hello\r\n${endMark('n1', 0)}prompt$ typed by hand\r\n`])
    expect(text(ev)).toBe('hello\r\n')
    expect(ev.at(-1)).toEqual({ kind: 'end', exitCode: 0 })
    expect(p.push('more output typed later')).toEqual([])
  })
  it('handles markers split across chunks', () => {
    const p = new CaptureParser('n1')
    const all = `junk${startMark('n1')}line 1\nline 2\n${endMark('n1', 127)}after`
    const chunks = all.match(/.{1,3}/gs)!
    const ev = collect(p, chunks)
    expect(text(ev)).toBe('line 1\nline 2\n')
    expect(ev.at(-1)).toEqual({ kind: 'end', exitCode: 127 })
  })
  it('ignores the echoed source line and another run’s markers', () => {
    const p = new CaptureParser('mine')
    const ev = collect(p, [`printf '\\033]7770;choo;start;mine\\007'\r\n`, startMark('other'), 'x', endMark('other', 0)])
    expect(ev).toEqual([])
    expect(p.started).toBe(false)
  })
  it('does not emit a partial end marker as output', () => {
    const p = new CaptureParser('n1')
    const ev = collect(p, [startMark('n1'), 'out\x1b]77', '70;choo;end;n1;', '0\x07'])
    expect(text(ev)).toBe('out')
    expect(ev.at(-1)).toEqual({ kind: 'end', exitCode: 0 })
  })
})

describe('stripAnsi and cleanOutput', () => {
  it('removes colors, cursor moves, OSC titles and links', () => {
    expect(stripAnsi('\x1b[1;32mPASS\x1b[0m test')).toBe('PASS test')
    expect(stripAnsi('\x1b]0;title\x07after')).toBe('after')
    expect(stripAnsi('\x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\')).toBe('link')
    expect(stripAnsi('\x1b[2K\x1b[1Gdone\x1b[?25h')).toBe('done')
  })
  it('keeps the last version of lines redrawn with \\r, and applies backspaces', () => {
    expect(cleanOutput('progress 10%\rprogress 55%\rprogress 100%\r\ndone\r\n')).toBe('progress 100%\ndone')
    expect(cleanOutput('abc\b\bX')).toBe('aXc')
  })
})

describe('truncateOutput', () => {
  it('leaves short output alone', () => {
    expect(truncateOutput('a\nb')).toEqual({ text: 'a\nb', cutLines: 0, cutChars: 0 })
  })
  it('keeps the head and tail and says how many lines were cut', () => {
    const lines = Array.from({ length: 1000 }, (_, i) => `line ${i}`)
    const r = truncateOutput(lines.join('\n'), { headLines: 5, tailLines: 5 })
    expect(r.cutLines).toBe(990)
    expect(r.text.split('\n')).toEqual([...lines.slice(0, 5), '… 990 lines cut …', ...lines.slice(995)])
  })
  it('trims one huge line by characters', () => {
    const r = truncateOutput('x'.repeat(50_000), { maxChars: 3000 })
    expect(r.text.length).toBeLessThan(3100)
    expect(r.text).toContain('characters cut')
  })
})

describe('HeadTail', () => {
  it('keeps a head and a rolling tail', () => {
    const b = new HeadTail(4, 4)
    b.push('abcdef')
    b.push('ghijkl')
    expect(b.text()).toBe('abcd\n… output cut …\nijkl')
  })
})

describe('resultMessage', () => {
  it('names the command, the exit code and fences the output', () => {
    expect(resultMessage('npm test', '\x1b[32mok\x1b[0m\r\n', 'exit', 0)).toBe('I ran `npm test` in the terminal (exit 0):\n\n```\nok\n```')
  })
  it('drops the shell prompt that follows an interrupted command', () => {
    const prompt = '\x1b[1mme@host\x1b[0m app % '
    const m = resultMessage('npm run dev', 'ready\r\n^C\r\nme@host app % ', 'interrupted', null, prompt)
    expect(m).toContain('```\nready\n^C\n```')
    expect(dropTrailingPrompt('a\nb', '')).toBe('a\nb')
  })
  it('says when it was stopped, still running or the terminal closed', () => {
    expect(resultMessage('npm run dev', '', 'interrupted', null)).toContain('(stopped with Ctrl-C)')
    expect(resultMessage('npm run dev', 'ready', 'detached', null)).toContain('still running')
    expect(resultMessage('npm run dev', '', 'closed', null)).toContain('(no output)')
  })
  it('shows a multi-line command in a block, and uses another fence when the output has ```', () => {
    const m = resultMessage('cd app\nnpm test', 'has ``` inside', 'exit', 1)
    expect(m.startsWith('I ran this in the terminal (exit 1):\n```sh\ncd app\nnpm test\n```')).toBe(true)
    expect(m).toContain('~~~~\nhas ``` inside\n~~~~')
  })
})
