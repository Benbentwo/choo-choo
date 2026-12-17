import { describe, it, expect } from 'vitest'
import { createGeminiParser, geminiApprovalMode, geminiArgs, geminiEnv, geminiPromptWithImages } from '../src/main/gemini'

describe('gemini', () => {
  it('trusts the workspace folder, since headless Gemini CLI refuses untrusted ones', () => {
    expect(geminiEnv({ PATH: '/bin', GEMINI_API_KEY: 'k' })).toEqual({ PATH: '/bin', GEMINI_API_KEY: 'k', GEMINI_CLI_TRUST_WORKSPACE: 'true' })
  })

  it('maps plan and permission modes to Gemini CLI approval modes', () => {
    expect(geminiApprovalMode({ readOnly: true })).toBe('plan')
    expect(geminiApprovalMode({ readOnly: true, permission: 'full' })).toBe('plan')
    expect(geminiApprovalMode({ permission: 'edits' })).toBe('auto_edit')
    expect(geminiApprovalMode({ permission: 'full' })).toBe('yolo')
    expect(geminiApprovalMode({})).toBe('yolo')
  })

  it('builds stream-json args for Gemini and Neon, resuming and adding directories', () => {
    expect(geminiArgs({ prompt: 'hi' })).toEqual(['--output-format', 'stream-json', '--approval-mode', 'yolo', '-p', 'hi'])
    expect(
      geminiArgs({
        model: 'gemini-4-neon',
        readOnly: true,
        additionalDirectories: ['/extra/a', '/extra/b'],
        sessionId: 'sess-1',
        prompt: 'plan this'
      })
    ).toEqual([
      '--output-format',
      'stream-json',
      '--approval-mode',
      'plan',
      '-m',
      'gemini-4-neon',
      '--include-directories',
      '/extra/a,/extra/b',
      '--resume',
      'sess-1',
      '-p',
      'plan this'
    ])
    // Windows stdin mode omits -p
    expect(geminiArgs({ model: 'gemini-4-neon' })).toEqual(['--output-format', 'stream-json', '--approval-mode', 'yolo', '-m', 'gemini-4-neon'])
  })

  it('appends @image paths to the prompt when images are attached', () => {
    expect(geminiPromptWithImages('fix this layout', [])).toBe('fix this layout')
    expect(geminiPromptWithImages('fix this layout', ['/tmp/a.png', '/tmp/b.jpg'])).toBe('fix this layout\n\n@/tmp/a.png @/tmp/b.jpg')
    expect(geminiPromptWithImages('', ['/tmp/a.png'])).toBe('@/tmp/a.png')
  })

  it('parses stream-json events into streaming text, normalized tools, errors and results', () => {
    let seq = 0
    const parser = createGeminiParser(() => `id-${++seq}`)

    const init = parser.feed({ type: 'init', session_id: 's-123', model: 'gemini-4-neon' }, 1)
    expect(init).toEqual({ items: [], sessionId: 's-123', model: 'gemini-4-neon' })

    const d1 = parser.feed({ type: 'message', role: 'assistant', delta: true, content: 'Checking ' }, 2)
    expect(d1.items).toEqual([{ id: 'id-1', kind: 'assistant', text: 'Checking ', streaming: true, ts: 2 }])

    const d2 = parser.feed({ type: 'message', role: 'assistant', delta: true, content: 'files.' }, 3)
    expect(d2.items).toEqual([{ id: 'id-1', kind: 'assistant', text: 'Checking files.', streaming: true, ts: 2 }])

    // Tool use flushes streaming assistant text and normalizes tool names + file_path
    const tu = parser.feed({ type: 'tool_use', tool_id: 't1', tool_name: 'read_file', parameters: { path: 'src/app.ts' } }, 4)
    expect(tu.items).toEqual([
      { id: 'id-1', kind: 'assistant', text: 'Checking files.', streaming: false, ts: 2 },
      { id: 't1', kind: 'tool', name: 'Read', input: { path: 'src/app.ts', file_path: 'src/app.ts' }, ts: 4 }
    ])

    const tr = parser.feed({ type: 'tool_result', tool_id: 't1', status: 'success', output: 'export const x = 1' }, 5)
    expect(tr.items).toEqual([
      { id: 't1', kind: 'tool', name: 'Read', input: { path: 'src/app.ts', file_path: 'src/app.ts' }, result: 'export const x = 1', isError: false, ts: 4 }
    ])

    // Shell tool + failure
    parser.feed({ type: 'tool_use', tool_id: 't2', tool_name: 'run_shell_command', parameters: { command: 'npm test' } }, 6)
    const trFail = parser.feed({ type: 'tool_result', tool_id: 't2', status: 'error', output: 'failed' }, 7)
    expect(trFail.items[0]).toMatchObject({ id: 't2', name: 'Bash', result: 'failed', isError: true })

    // Non-delta assistant message
    const full = parser.feed({ type: 'message', role: 'assistant', content: 'All done.' }, 8)
    expect(full.items).toEqual([{ id: 'id-2', kind: 'assistant', text: 'All done.', streaming: false, ts: 8 }])

    // Result event with stats
    const res = parser.feed({ type: 'result', status: 'success', stats: { input_tokens: 120, output_tokens: 45, latency_ms: 850 } }, 9)
    expect(res.result).toEqual({ ok: true, usage: { input_tokens: 120, output_tokens: 45 }, model: 'gemini-4-neon', durationMs: 850 })
  })

  it('closes dangling streaming text and unfinished tool calls on abort', () => {
    const parser = createGeminiParser(() => 'id-1')
    parser.feed({ type: 'tool_use', tool_id: 't1', tool_name: 'Bash', parameters: { command: 'sleep 10' } }, 1)
    parser.feed({ type: 'message', role: 'assistant', delta: true, content: 'Working' }, 2)
    const closed = parser.finish(true)
    expect(closed).toEqual([
      { id: 'id-1', kind: 'assistant', text: 'Working', streaming: false, ts: 2 },
      { id: 't1', kind: 'tool', name: 'Bash', input: { command: 'sleep 10' }, result: 'Stopped', isError: true, ts: 1 }
    ])
  })

  it('surfaces error events and failed results', () => {
    const parser = createGeminiParser(() => 'id-1')
    expect(parser.feed({ type: 'error', message: 'Quota exceeded' }, 10).items).toEqual([{ id: 'err-10', kind: 'error', text: 'Quota exceeded', ts: 10 }])
    const failed = parser.feed({ type: 'result', status: 'error', error: { message: 'Turn failed' } }, 11)
    expect(failed.result).toEqual({ ok: false, usage: undefined, model: undefined, durationMs: undefined })
    expect(failed.items).toEqual([{ id: 'err-11', kind: 'error', text: 'Turn failed', ts: 11 }])
  })
})
