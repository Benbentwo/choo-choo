import { describe, it, expect } from 'vitest'
import { expandHome, isInside } from '../src/main/paths'

describe('isInside', () => {
  it('matches POSIX paths as before', () => {
    expect(isInside('/repo', '/repo', 'darwin')).toBe(true)
    expect(isInside('/repo', '/repo/src/a.ts', 'darwin')).toBe(true)
    expect(isInside('/repo', '/repo-two/a.ts', 'linux')).toBe(false)
    expect(isInside('/repo', '/repo/../etc', 'linux')).toBe(false)
    expect(isInside('/Repo', '/repo/a', 'linux')).toBe(false)
  })

  it('handles Windows drives, separators and case', () => {
    expect(isInside('C:\\code\\app', 'C:\\code\\app\\src\\a.ts', 'win32')).toBe(true)
    expect(isInside('C:\\code\\app', 'c:/Code/App/src', 'win32')).toBe(true)
    expect(isInside('C:\\code\\app', 'C:\\code\\app-two', 'win32')).toBe(false)
    expect(isInside('C:\\code\\app', 'D:\\code\\app', 'win32')).toBe(false)
  })
})

describe('expandHome', () => {
  it('expands ~ and ~/ everywhere, and ~\\ on Windows', () => {
    expect(expandHome('~/x', '/home/me', 'linux')).toBe('/home/me/x')
    expect(expandHome('~', '/home/me', 'darwin')).toBe('/home/me')
    expect(expandHome('~\\x', '/home/me', 'linux')).toBe('~\\x')
    expect(expandHome('~\\x', 'C:\\Users\\me', 'win32')).toBe('C:\\Users\\me\\x')
    expect(expandHome('~other', 'C:\\Users\\me', 'win32')).toBe('~other')
  })
})
