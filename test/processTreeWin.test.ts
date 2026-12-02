import { describe, it, expect } from 'vitest'
import { descendantsOf, parseWinProcesses } from '../src/main/processTree'

describe('parseWinProcesses', () => {
  it('reads the PowerShell Win32_Process JSON array', () => {
    const out = JSON.stringify([
      { ProcessId: 0, ParentProcessId: 0, CommandLine: null },
      { ProcessId: 4120, ParentProcessId: 900, CommandLine: '"C:\\app\\claude.exe" --output-format stream-json' },
      { ProcessId: 5000, ParentProcessId: 4120, CommandLine: 'node server.js' }
    ])
    expect(parseWinProcesses(out)).toEqual([
      { pid: 0, ppid: 0, command: '' },
      { pid: 4120, ppid: 900, command: '"C:\\app\\claude.exe" --output-format stream-json' },
      { pid: 5000, ppid: 4120, command: 'node server.js' }
    ])
  })

  it('accepts a single object, which ConvertTo-Json emits for one process', () => {
    expect(parseWinProcesses('{"ProcessId":7,"ParentProcessId":1,"CommandLine":"x"}\r\n')).toEqual([
      { pid: 7, ppid: 1, command: 'x' }
    ])
  })

  it('returns nothing for empty or broken output, and skips bad rows', () => {
    expect(parseWinProcesses('')).toEqual([])
    expect(parseWinProcesses('not json')).toEqual([])
    expect(parseWinProcesses('[{"ProcessId":"a","ParentProcessId":1},null,{"ProcessId":3,"ParentProcessId":2}]')).toEqual([
      { pid: 3, ppid: 2, command: '' }
    ])
  })

  it('feeds descendantsOf like ps output does', () => {
    const list = parseWinProcesses(
      JSON.stringify([
        { ProcessId: 10, ParentProcessId: 1, CommandLine: 'claude.exe' },
        { ProcessId: 11, ParentProcessId: 10, CommandLine: 'bash.exe' },
        { ProcessId: 12, ParentProcessId: 11, CommandLine: 'node.exe' }
      ])
    )
    expect(descendantsOf(list, 10).map((p) => p.pid)).toEqual([11, 12])
  })
})
