import { mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { saveFile } from '../src/main/fileSave'
import { onDiskChange, statusLabel } from '../src/renderer/src/fileEdit'

const tmp = () => mkdtempSync(join(tmpdir(), 'choo-edit-'))

describe('saveFile', () => {
  it('writes when the disk still holds the text the editor started from', () => {
    const root = tmp()
    writeFileSync(join(root, 'a.ts'), 'one\n')
    expect(saveFile(root, 'a.ts', 'two\n', 'one\n')).toEqual({ ok: true })
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('two\n')
  })

  it('refuses and returns the disk text when the file changed underneath', () => {
    const root = tmp()
    writeFileSync(join(root, 'a.ts'), 'agent wrote this\n')
    expect(saveFile(root, 'a.ts', 'mine\n', 'one\n')).toEqual({ ok: false, reason: 'changed', content: 'agent wrote this\n' })
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('agent wrote this\n')
  })

  it('reports a deleted file as changed, and recreates it when the editor expects it gone', () => {
    const root = tmp()
    expect(saveFile(root, 'gone.ts', 'x', 'was here')).toEqual({ ok: false, reason: 'changed', content: null })
    expect(saveFile(root, 'gone.ts', 'x', null)).toEqual({ ok: true })
    expect(readFileSync(join(root, 'gone.ts'), 'utf8')).toBe('x')
    // Expected gone, but something made it meanwhile: not overwritten.
    expect(saveFile(root, 'gone.ts', 'y', null)).toEqual({ ok: false, reason: 'changed', content: 'x' })
  })

  it('never writes outside the workspace, by path or through a symlink', () => {
    const root = tmp()
    const outside = tmp()
    writeFileSync(join(outside, 'secret'), 's')
    expect(saveFile(root, '../x', 'x', null)).toMatchObject({ ok: false, reason: 'error' })
    symlinkSync(outside, join(root, 'link'))
    expect(saveFile(root, 'link/secret', 'x', 's')).toMatchObject({ ok: false, reason: 'error' })
    symlinkSync(join(outside, 'secret'), join(root, 'file-link'))
    expect(saveFile(root, 'file-link', 'x', 's')).toMatchObject({ ok: false, reason: 'error' })
    expect(readFileSync(join(outside, 'secret'), 'utf8')).toBe('s')
    mkdirSync(join(root, 'sub'))
    expect(saveFile(root, 'sub/new.md', 'hi', null)).toEqual({ ok: true })
    expect(existsSync(join(root, 'sub/new.md'))).toBe(true)
  })
})

describe('onDiskChange', () => {
  it('does nothing when the disk is unchanged', () => {
    expect(onDiskChange('edited', 'base', 'base')).toBe('none')
  })
  it('takes the new text when there are no unsaved edits', () => {
    expect(onDiskChange('base', 'base', 'agent')).toBe('reload')
  })
  it('asks when both sides changed or the file was deleted', () => {
    expect(onDiskChange('mine', 'base', 'agent')).toBe('conflict')
    expect(onDiskChange('base', 'base', null)).toBe('conflict')
  })
  it('labels every status', () => {
    for (const s of ['saved', 'unsaved', 'saving', 'conflict', 'error'] as const) expect(statusLabel(s)).toBeTruthy()
  })
})
