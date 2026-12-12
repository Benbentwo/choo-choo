import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TerminalRun } from '../src/shared/types'
import * as terminalRun from '../src/main/terminalRun'
import { endMark, startMark } from '../src/shared/runInTerminal'

const T = 'ws1:term-1'
let sent: { chatId: string; text: string }[]
let writes: string[]
let changes: TerminalRun[]

beforeEach(() => {
  sent = []
  writes = []
  changes = []
  terminalRun.init({
    ensureTerminal: async () => {},
    write: (_id, d) => writes.push(d),
    shellPath: () => '/bin/zsh',
    lastLine: () => '% ',
    sendResult: (chatId, text) => sent.push({ chatId, text }),
    changed: (r) => changes.push(r)
  })
})
afterEach(() => vi.useRealTimers())

const start = (command = 'npm test') => terminalRun.start({ terminalId: T, workspaceId: 'ws1', chatId: 'chat1', itemId: 'item1', command })
const nonceOf = (run: TerminalRun) => run.id.replace(/-/g, '').slice(0, 16)

describe('terminalRun', () => {
  it('types a source line, captures between markers and sends the result to the chat', async () => {
    const run = await start()
    expect(writes).toHaveLength(1)
    const path = join(terminalRun.runDir(), writes[0].match(/\/(\w+\.sh)"/)![1])
    expect(readFileSync(path, 'utf8')).toContain('npm test')
    terminalRun.onData(T, `% ${writes[0]}\n${startMark(nonceOf(run))}\x1b[32m3 passed\x1b[0m\r\n`)
    expect(terminalRun.isCapturing(T)).toBe(true)
    terminalRun.onData(T, `${endMark(nonceOf(run), 0)}% `)
    expect(sent).toEqual([{ chatId: 'chat1', text: 'I ran `npm test` in the terminal (exit 0):\n\n```\n3 passed\n```' }])
    expect(changes.at(-1)).toMatchObject({ status: 'done', exitCode: 0, sent: true })
    expect(existsSync(path)).toBe(false)
  })

  it('never sends what the person types in the terminal', async () => {
    terminalRun.onInput(T, 'ls\r')
    terminalRun.onData(T, 'ls\r\nfile-a file-b\r\n% ')
    terminalRun.onClosed(T)
    expect(sent).toEqual([])
    // And after a Claude run ends, later output stays local too.
    const run = await start('echo hi')
    terminalRun.onData(T, `${startMark(nonceOf(run))}hi\n${endMark(nonceOf(run), 0)}`)
    terminalRun.onData(T, 'whoami\r\nsomeone\r\n')
    expect(sent).toHaveLength(1)
  })

  it('ends with the output so far on Ctrl-C', async () => {
    vi.useFakeTimers()
    const run = await start('npm run dev')
    terminalRun.onData(T, `${startMark(nonceOf(run))}ready on :5173\n`)
    terminalRun.onInput(T, '\x03')
    expect(sent).toEqual([])
    vi.advanceTimersByTime(2000)
    expect(sent[0].text).toContain('(stopped with Ctrl-C)')
    expect(sent[0].text).toContain('ready on :5173')
    expect(terminalRun.isCapturing(T)).toBe(false)
  })

  it('takes the real exit code when the command reports one after Ctrl-C', async () => {
    vi.useFakeTimers()
    const run = await start('sleep 100')
    terminalRun.onData(T, startMark(nonceOf(run)))
    terminalRun.onInput(T, '\x03')
    terminalRun.onData(T, `^C${endMark(nonceOf(run), 130)}`)
    vi.advanceTimersByTime(2000)
    expect(sent).toHaveLength(1)
    expect(sent[0].text).toContain('(exit 130)')
  })

  it('sends what it has when the terminal closes or the person stops waiting', async () => {
    const a = await start('npm run dev')
    terminalRun.onData(T, `${startMark(nonceOf(a))}listening\n`)
    terminalRun.detach(a.id)
    expect(sent[0].text).toContain('still running')
    // Detached: the rest of its output is not captured.
    terminalRun.onData(T, 'GET / 200\n')
    expect(sent).toHaveLength(1)

    const b = await start('tail -f log')
    terminalRun.onData(T, `${startMark(nonceOf(b))}line\n`)
    terminalRun.onClosed(T)
    expect(sent[1].text).toContain('the terminal closed')
  })

  it('drops captures without sending when the app quits or the workspace goes away', async () => {
    const run = await start('npm run dev')
    terminalRun.onData(T, `${startMark(nonceOf(run))}listening\n`)
    terminalRun.abandon('ws1:')
    terminalRun.onClosed(T)
    expect(sent).toEqual([])
    expect(changes.at(-1)).toMatchObject({ status: 'closed' })
    expect(terminalRun.isCapturing(T)).toBe(false)
  })

  it('refuses a second Claude command in a terminal that is still capturing', async () => {
    await start('npm run dev')
    await expect(start('npm test')).rejects.toThrow(/already running/)
  })
})
