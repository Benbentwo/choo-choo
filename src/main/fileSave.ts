import { closeSync, constants, existsSync, ftruncateSync, openSync, readFileSync, realpathSync, writeSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type { FileSaveResult } from '@shared/types'

/** Files bigger than this open read-only, as the file tab already refuses to show them. */
export const MAX_EDIT_BYTES = 1024 * 1024

const inside = (root: string, p: string) => {
  const r = relative(root, p)
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

/**
 * Writes an edit from a file tab, but only over the text the editor started from. If the file on disk
 * is no longer `expected` (the agent, a terminal or another app changed it since the editor last read
 * or saved it), nothing is written and the disk's text comes back so the person can choose.
 * The real path must stay inside the worktree, so a symlink can't send the write somewhere else.
 */
export function saveFile(root: string, rel: string, content: string, expected: string | null): FileSaveResult {
  const abs = resolve(root, rel)
  if (!inside(root, abs)) return { ok: false, reason: 'error', message: 'Path is outside the workspace' }
  if (Buffer.byteLength(content) > MAX_EDIT_BYTES) return { ok: false, reason: 'error', message: 'File is larger than 1 MB' }
  try {
    const realRoot = realpathSync(root)
    const exists = existsSync(abs)
    const real = exists ? realpathSync(abs) : resolve(realpathSync(dirname(abs)), abs.slice(dirname(abs).length + 1))
    if (!inside(realRoot, real)) return { ok: false, reason: 'error', message: 'Path is outside the workspace' }
    if (!exists && expected !== null) return { ok: false, reason: 'changed', content: null }
    // One open file for the check and the write, so nothing can swap the file in between. A file that
    // wasn't there is created only if it still isn't ('wx').
    let fd: number
    try {
      fd = exists ? openSync(abs, constants.O_RDWR | constants.O_NOFOLLOW) : openSync(abs, 'wx')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return { ok: false, reason: 'changed', content: readFileSync(abs, 'utf8') }
      throw e
    }
    try {
      const disk = exists ? readFileSync(fd, 'utf8') : null
      if (disk !== expected) return { ok: false, reason: 'changed', content: disk }
      ftruncateSync(fd, 0)
      writeSync(fd, content, 0, 'utf8')
    } finally {
      closeSync(fd)
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) }
  }
}
