import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { repoStatus, statusTargets } from '../src/main/repoStatus'

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...a], { cwd, stdio: 'pipe' }).toString()

describe('repo_status', () => {
  it('reports branch, behind after fetch, changes and plain folders, without touching the working tree', async () => {
    const root = mkdtempSync(join(tmpdir(), 'choo-rs-'))
    const origin = join(root, 'origin')
    mkdirSync(origin)
    git(origin, 'init', '-q')
    writeFileSync(join(origin, 'a.txt'), '1')
    git(origin, 'add', '.')
    git(origin, 'commit', '-qm', 'one')
    git(root, 'clone', '-q', origin, 'clone')
    const clone = join(root, 'clone')
    writeFileSync(join(origin, 'a.txt'), '2')
    git(origin, 'commit', '-qam', 'two')
    writeFileSync(join(clone, 'new.txt'), 'x')
    const before = git(clone, 'rev-parse', 'HEAD')

    const s = await repoStatus(clone, 'game')
    expect(s).toMatchObject({ name: 'game', git: true, branch: 'main', upstream: 'origin/main', fetched: true, ahead: 0, behind: 1, changes: 1, changed: ['?? new.txt'] })
    expect(git(clone, 'rev-parse', 'HEAD')).toBe(before)
    expect(git(clone, 'status', '--porcelain')).toBe('?? new.txt\n')

    const plain = join(root, 'Shared')
    mkdirSync(plain)
    expect(await repoStatus(plain)).toEqual({ name: 'Shared', path: plain, git: false })
  })

  it('covers repos, folders and the repos inside folders once each', () => {
    const t = statusTargets([{ name: 'game', path: '/p/game' }], ['/p/Shared', '/p/game'], (f) => (f === '/p/Shared' ? ['Plugins/A', 'Plugins/B'] : ['.']))
    expect(t).toEqual([
      { name: 'game', path: '/p/game' },
      { name: 'Shared', path: '/p/Shared' },
      { name: 'Shared/Plugins/A', path: join('/p/Shared', 'Plugins/A') },
      { name: 'Shared/Plugins/B', path: join('/p/Shared', 'Plugins/B') }
    ])
  })
})
