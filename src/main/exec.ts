import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const base = promisify(execFile)

/**
 * `execFile` as a promise. On Windows it never opens a console window: without `windowsHide` every
 * `git` or `gh` call from a windowed app flashes one. No effect on macOS and Linux.
 */
export const exec = ((file: string, args?: readonly string[] | null, options?: object) =>
  base(file, args ?? [], { windowsHide: true, ...options } as never)) as unknown as typeof base
