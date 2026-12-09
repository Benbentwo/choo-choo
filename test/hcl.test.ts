import { describe, expect, it } from 'vitest'
import { hclLanguage, isHclFile, isHclLang } from '../src/renderer/src/hcl'
import { highlightLines, parserFor } from '../src/renderer/src/syntax'

const src = `# Scrape only ready pods.
resource "kubernetes_manifest" "monitor" {
  relabelings = [{
    regex  = "true-\${var.name}"
    action = true
    count  = 3
  }]
  value = lookup(local.map, "k")
}`

const classesOn = (line: string, toks: { from: number; to: number; cls: string }[]) =>
  Object.fromEntries(toks.map((t) => [line.slice(t.from, t.to), t.cls]))

describe('HCL syntax colors', () => {
  it('matches Terraform files and fence languages', () => {
    expect(isHclFile('components/main.tf')).toBe(true)
    expect(isHclFile('prod.tfvars')).toBe(true)
    expect(isHclFile('.terraform.lock.hcl')).toBe(true)
    expect(isHclFile('main.ts')).toBe(false)
    expect(isHclLang('Terraform')).toBe(true)
  })

  it('colors comments, block types, attributes, strings, numbers and calls', async () => {
    expect(await parserFor('eks/main.tf')).toBe(hclLanguage().parser)
    const lines = src.split('\n')
    const toks = highlightLines(src, hclLanguage().parser)
    expect(classesOn(lines[0], toks[0])).toEqual({ '# Scrape only ready pods.': 'syn-comment' })
    expect(classesOn(lines[1], toks[1])).toMatchObject({ resource: 'syn-keyword', '"kubernetes_manifest"': 'syn-string' })
    expect(classesOn(lines[2], toks[2])).toEqual({ relabelings: 'syn-property' })
    expect(classesOn(lines[3], toks[3])).toMatchObject({ regex: 'syn-property' })
    expect(toks[3].some((t) => t.cls === 'syn-string')).toBe(true)
    expect(classesOn(lines[4], toks[4])).toMatchObject({ action: 'syn-property', true: 'syn-number' })
    expect(classesOn(lines[5], toks[5])).toMatchObject({ count: 'syn-property', '3': 'syn-number' })
    expect(classesOn(lines[7], toks[7])).toMatchObject({ value: 'syn-property', lookup: 'syn-function', '"k"': 'syn-string' })
  })
})
