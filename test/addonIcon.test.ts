// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AddonIcon } from '../src/renderer/src/components/Addons'

const draw = (icon?: string, rev?: number) => renderToStaticMarkup(createElement(AddonIcon, { addon: { key: 'plan-board-x', rev }, icon }))

describe('AddonIcon', () => {
  it('draws Lucide icons by their kebab-case names, in the theme color', () => {
    expect(draw('calendar-check')).toContain('lucide-calendar-check')
    expect(draw('building-2')).toContain('lucide-building-2')
    expect(draw('rocket')).toContain('stroke="currentColor"')
  })
  it("uses the app's own icon for the names buttons always had", () => {
    expect(draw('plus')).not.toContain('lucide')
    expect(draw('plus')).toContain('M12 5v14M5 12h14')
  })
  it("shows an image from the add-on's folder through its own scheme", () => {
    expect(draw('ui/my icon.svg')).toContain('src="choo-addon://plan-board-x/ui/my%20icon.svg"')
    expect(draw('ui/icon.png', 3)).toContain('src="choo-addon://plan-board-x/ui/icon.png?rev=3"')
  })
  it('falls back to the add-on mark when there is no icon or no such Lucide icon', () => {
    const mark = draw(undefined)
    expect(mark).toContain('<rect')
    expect(draw('not-a-real-icon-name')).toBe(mark)
    // Lucide's own helpers are not icons.
    expect(draw('icon')).toBe(mark)
    expect(draw('create-lucide-icon')).toBe(mark)
  })
})
