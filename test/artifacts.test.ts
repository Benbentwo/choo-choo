import { describe, expect, it } from 'vitest'
import { artifactLabel, canShowInPane, cleanArtifactTitle, isSignInPage, parseArtifactLink, plainUserAgent, signInDone } from '../src/shared/artifacts'
import * as L from '../src/shared/layout'

describe('artifact links', () => {
  it('knows every kind of claude.ai artifact link', () => {
    expect(parseArtifactLink('https://claude.ai/artifact/AbCdEf123')).toEqual({ url: 'https://claude.ai/artifact/AbCdEf123', id: 'AbCdEf123' })
    expect(parseArtifactLink('https://claude.ai/public/artifacts/0f6a1c2e-1111-4a3b-9c1d-2e3f4a5b6c7d')?.id).toBe('0f6a1c2e-1111-4a3b-9c1d-2e3f4a5b6c7d')
    expect(parseArtifactLink('https://claude.ai/code/artifact/0f6a1c2e-1111-4a3b-9c1d-2e3f4a5b6c7d')?.id).toBe('0f6a1c2e-1111-4a3b-9c1d-2e3f4a5b6c7d')
    expect(parseArtifactLink('https://claude.site/artifacts/0f6a1c2e-1111')?.id).toBe('0f6a1c2e-1111')
    expect(parseArtifactLink('https://claude.ai/cowork-artifact?shared=Zz9_aB-c1')?.id).toBe('Zz9_aB-c1')
    expect(parseArtifactLink(' https://claude.ai/artifact/AbCdEf123/ ')?.id).toBe('AbCdEf123')
  })
  it('leaves other links alone', () => {
    for (const href of [
      undefined,
      '',
      'not a url',
      'http://claude.ai/artifact/AbCdEf123',
      'https://claude.ai.example.com/artifact/AbCdEf123',
      'https://example.com/artifact/AbCdEf123',
      'https://claude.ai/chat/AbCdEf123',
      'https://claude.ai/settings',
      'https://claude.ai/artifact/AbCdEf123/edit',
      'https://user:pw@claude.ai/artifact/AbCdEf123',
      'https://claude.ai:8443/artifact/AbCdEf123',
      'https://claude.ai/cowork-artifact?shared=../x'
    ])
      expect(parseArtifactLink(href)).toBeNull()
  })
})

describe('where the artifact pane may go', () => {
  it('stays on claude.ai and its artifact domains, over https', () => {
    expect(canShowInPane('https://claude.ai/artifact/AbCdEf123')).toBe(true)
    expect(canShowInPane('https://claude.ai/login')).toBe(true)
    expect(canShowInPane('https://a1b2.frame.claudeusercontent.com/x')).toBe(true)
    expect(canShowInPane('https://claude.site/artifacts/x')).toBe(true)
    expect(canShowInPane('http://claude.ai/')).toBe(false)
    expect(canShowInPane('https://accounts.google.com/o/oauth2')).toBe(false)
    expect(canShowInPane('https://claude.ai.evil.example/')).toBe(false)
    expect(canShowInPane('https://evilclaude.ai/')).toBe(false)
    expect(canShowInPane('file:///etc/passwd')).toBe(false)
    expect(canShowInPane('javascript:alert(1)')).toBe(false)
  })
  it('tells sign-in pages apart, and when sign-in is done', () => {
    expect(isSignInPage('https://claude.ai/login?returnTo=%2Fartifact%2Fx')).toBe(true)
    expect(isSignInPage('https://claude.ai/magic-link#abc')).toBe(true)
    expect(isSignInPage('https://claude.ai/artifact/AbCdEf123')).toBe(false)
    expect(isSignInPage('https://accounts.google.com/login')).toBe(false)
    expect(signInDone('https://claude.ai/login')).toBe(false)
    expect(signInDone('https://accounts.google.com/signin')).toBe(false)
    expect(signInDone('https://claude.ai/new')).toBe(true)
    expect(signInDone('https://claude.ai/artifact/AbCdEf123')).toBe(true)
  })
  it('says it is Chromium and nothing more', () => {
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) choo-choo/0.4.1 Chrome/140.0.7339.41 Electron/45.2.3 Safari/537.36'
    expect(plainUserAgent(ua)).toBe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.7339.41 Safari/537.36')
  })
  it('labels tabs', () => {
    expect(artifactLabel('https://claude.ai/artifact/AbCdEf123')).toBe('Claude artifact')
    expect(cleanArtifactTitle('Milestone plan - Claude')).toBe('Milestone plan')
    expect(cleanArtifactTitle('Milestone plan | Claude')).toBe('Milestone plan')
    expect(cleanArtifactTitle('Claude')).toBe('Claude')
  })
})

describe('artifacts in the layout', () => {
  const url = 'https://claude.ai/artifact/AbCdEf123'
  it('opens as a tab beside the chat and closes like a file', () => {
    let g = L.newGroup(['c1'])
    g = L.showDoc(g, { kind: 'artifact', path: url })
    g = L.showDoc(g, { kind: 'file', path: 'src/a.ts' })
    expect(L.docTabs(g).map((d) => d.kind)).toEqual(['artifact', 'file'])
    g = L.showDoc(g, null)
    expect(L.docTabs(g)).toHaveLength(2)
    g = L.closeDoc(g, { kind: 'artifact', path: url })
    expect(L.docTabs(g).map((d) => d.kind)).toEqual(['file'])
  })
  it('gets a pane of its own, shown once', () => {
    let l = L.show(null, { kind: 'artifact', url })
    expect(L.isLayout(l)).toBe(true)
    l = L.show(l, { kind: 'empty' }, 'right')
    const again = L.show(l, { kind: 'artifact', url }, 'right')
    expect(L.leaves(again)).toHaveLength(2)
    expect(L.focusedLeaf(again).view).toEqual({ kind: 'artifact', url })
    expect(L.isLayout({ root: { kind: 'leaf', id: 'x', view: { kind: 'artifact' } }, focus: 'x' })).toBe(false)
  })
  it('survives pruning', () => {
    const l = L.show(null, { kind: 'artifact', url })
    expect(L.prune(l, { workspaces: new Set(), chatsOf: () => [] })).toBe(l)
  })
})
