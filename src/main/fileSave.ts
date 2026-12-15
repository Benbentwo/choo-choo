import { closeSync, constants, ftruncateSync, openSync, readFileSync, realpathSync, writeSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type { FileSaveResult } from '@shared/types'

/** Files bigger than this open read-only, as the file tab already refuses to show them. */
export const MAX_EDIT_BYTES = 1024 * 1024

const inside = (root: string, p: string) => {
  const r = relative(root, p)
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

const code = (e: unknown) => (e as NodeJS.ErrnoException)?.code

/** Opens the file for the check and the write: the existing file (never through a symlink), or a new one only if it's still missing. */
function openForSave(abs: string, expected: string | null): { fd: number; created: boolean } | 'changed' {
  try {
    return { fd: openSync(abs, constants.O_RDWR | (constants.O_NOFOLLOW ?? 0)), created: false }
  } catch (e) {
    if (code(e) !== 'ENOENT') throw e
  }
  if (expected !== null) return 'changed'
  try {
    return { fd: openSync(abs, 'wx'), created: true }
  } catch (e) {
    if (code(e) === 'EEXIST') return 'changed'
    throw e
  }
}

/**
 * Writes an edit from a file tab, but only over the text the editor started from. If the file on disk
 * is no longer `expected` (the agent, a terminal or another app changed it since the editor last read
 * or saved it), nothing is written and the disk's text comes back so the person can choose.
 * The check and the write go through one open file, so nothing can swap the file in between, and the
 * folder's real path must stay inside the worktree, so a symlink can't send the write somewhere else.
 */
export function saveFile(root: string, rel: string, content: string, expected: string | null): FileSaveResult {
  const abs = resolve(root, rel)
  if (!inside(root, abs)) return { ok: false, reason: 'error', message: 'Path is outside the workspace' }
  if (Buffer.byteLength(content) > MAX_EDIT_BYTES) return { ok: false, reason: 'error', message: 'File is larger than 1 MB' }
  try {
    const realRoot = realpathSync(root)
    if (!inside(realRoot, realpathSync(dirname(abs)))) return { ok: false, reason: 'error', message: 'Path is outside the workspace' }
    const opened = openForSave(abs, expected)
    if (opened === 'changed') {
      let disk: string | null = null
      try {
        disk = readFileSync(abs, 'utf8')
      } catch {
        disk = null
      }
      return { ok: false, reason: 'changed', content: disk }
    }
    const { fd, created } = opened
    try {
      // Windows has no O_NOFOLLOW: refuse a file whose real path (a symlink's target) is outside.
      if (!created && !inside(realRoot, realpathSync(abs))) return { ok: false, reason: 'error', message: 'Path is outside the workspace' }
      const disk = created ? null : readFileSync(fd, 'utf8')
      if (disk !== expected) return { ok: false, reason: 'changed', content: disk }
      ftruncateSync(fd, 0)
      writeSync(fd, content, 0, 'utf8')
    } finally {
      closeSync(fd)
    }
    return { ok: true }
  } catch (e) {
    if (code(e) === 'ELOOP') return { ok: false, reason: 'error', message: 'Path is outside the workspace' }
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) }
  }
}
