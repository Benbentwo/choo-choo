import { describe, expect, it } from 'vitest'
import { changeTree, type ChangeNode } from '../src/renderer/src/changeTree'

const shape = (nodes: ChangeNode<{ path: string }>[]): unknown[] => nodes.map((n) => (n.children ? { [n.name]: shape(n.children) } : n.name))

describe('changeTree', () => {
  it('puts folders before files, each sorted by name', () => {
    const t = changeTree([{ path: 'b.ts' }, { path: 'src/z.ts' }, { path: 'a.ts' }, { path: 'src/a.ts' }])
    expect(shape(t)).toEqual([{ src: ['a.ts', 'z.ts'] }, 'a.ts', 'b.ts'])
  })

  it('folds a chain of single folders into one row, as GitHub does', () => {
    const t = changeTree([{ path: 'docs/adr/README.md' }, { path: 'stacks/orgs/a/dev/eks.yaml' }, { path: 'stacks/orgs/a/prod/eks.yaml' }, { path: 'stacks/catalog/x.yaml' }])
    expect(shape(t)).toEqual([{ 'docs/adr': ['README.md'] }, { stacks: [{ catalog: ['x.yaml'] }, { 'orgs/a': [{ dev: ['eks.yaml'] }, { prod: ['eks.yaml'] }] }] }])
    expect(t[1].children![1].path).toBe('stacks/orgs/a')
  })

  it('keeps the change on each file node', () => {
    const c = { path: 'src/x.ts', status: 'M' }
    expect(changeTree([c])[0].children![0].item).toBe(c)
  })
})
