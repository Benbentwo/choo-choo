import { describe, expect, it } from 'vitest'
import type { ChatItem } from '../src/shared/types'
import { buttonAction, chatOutline } from '../src/renderer/src/chatOutline'
import { addonMessage, AUTO_UPDATE_PREFIX } from '../src/shared/projects'

const user = (id: string, text: string, extra: Partial<ChatItem> = {}): ChatItem => ({ id, kind: 'user', text, ts: 0, ...extra }) as ChatItem
const text = (id: string): ChatItem => ({ id, kind: 'assistant', text: id, ts: 0 }) as ChatItem

describe('chatOutline', () => {
  it('lists only the messages the person sent, by their first line', () => {
    const items = [user('u1', 'Launch v2 onboarding\nwith the new copy'), text('a1'), user('u2', '\n\n  Now add tests  '), text('a2')]
    expect(chatOutline(items)).toEqual([
      { id: 'u1', label: 'Launch v2 onboarding' },
      { id: 'u2', label: 'Now add tests' }
    ])
  })

  it('skips messages that were never sent', () => {
    expect(chatOutline([user('u1', 'hi'), user('u2', 'stopped first', { unsent: true } as Partial<ChatItem>)]).map((e) => e.id)).toEqual(['u1'])
  })

  it('leaves out messages the app sent on its own', () => {
    const items = [
      user('u1', 'Launch v2 onboarding'),
      user('auto', `${AUTO_UPDATE_PREFIX}\n- Onboarding (ws1) finished.`),
      user('adv', 'Check the tests first', { fromAdvisor: true } as Partial<ChatItem>),
      user('restart', 'Pick up where you left off', { afterRestart: true } as Partial<ChatItem>),
      user('u2', 'Now add tests')
    ]
    expect(chatOutline(items).map((e) => e.id)).toEqual(['u1', 'u2'])
  })

  it("labels an add-on's message by its own first line", () => {
    expect(chatOutline([user('u1', addonMessage('Board', 'Build the signup form'))])).toEqual([{ id: 'u1', label: 'Build the signup form' }])
  })

  it('labels button prompts by the button', () => {
    const prompt = 'Review the changes on this branch compared to `main`. Look for bugs.'
    expect(buttonAction(prompt)).toBe('Review code')
    expect(chatOutline([user('u', prompt)])[0].label).toBe('Review code')
  })

  it('truncates long lines and skips code fences', () => {
    const long = 'x'.repeat(200)
    const label = chatOutline([user('u', long)])[0].label
    expect(label.length).toBeLessThanOrEqual(80)
    expect(label.endsWith('…')).toBe(true)
    expect(chatOutline([user('u', '```ts\nconst a = 1\n```')])[0].label).toBe('const a = 1')
  })

  it('names a message with only images', () => {
    expect(chatOutline([user('u', '', { images: ['data:image/png;base64,'] } as Partial<ChatItem>)])[0].label).toBe('Image')
  })
})
