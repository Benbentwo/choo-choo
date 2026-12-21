import { describe, it, expect } from 'vitest'
import { canRetryDownload, canUpdateInstalledClaude, compareVersions, isNewer, newestVersion, parseVersion, pickClaude, shortUpdateError, updateFile, upgradeClaudeBinary } from '../src/shared/updates'

describe('parseVersion', () => {
  it('reads claude --version output and release tags', () => {
    expect(parseVersion('2.1.318 (Claude Code)\n')).toBe('2.1.318')
    expect(parseVersion('v0.2.0')).toBe('0.2.0')
    expect(parseVersion('v1.0.0-beta.2')).toBe('1.0.0-beta.2')
    expect(parseVersion('no version here')).toBeUndefined()
  })
})

describe('compareVersions', () => {
  it('compares numerically, not as text', () => {
    expect(compareVersions('2.1.319', '2.1.318')).toBeGreaterThan(0)
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
  })
  it('puts pre-releases before the release', () => {
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBeLessThan(0)
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBeGreaterThan(0)
  })
  it('orders beta builds by number, not as text', () => {
    expect(compareVersions('0.2.0-beta.10', '0.2.0-beta.9')).toBeGreaterThan(0)
    expect(compareVersions('0.2.0-beta.9', '0.2.0-beta.10')).toBeLessThan(0)
    expect(compareVersions('0.2.0-beta.9.2', '0.2.0-beta.9')).toBeGreaterThan(0)
    expect(compareVersions('0.2.0-alpha.3', '0.2.0-beta.1')).toBeLessThan(0)
    expect(compareVersions('0.2.1-beta.1', '0.2.0')).toBeGreaterThan(0)
  })
  it('newestVersion picks the highest', () => {
    expect(newestVersion(['0.1.0', '0.2.0-beta.12', undefined, '0.2.0-beta.3'])).toBe('0.2.0-beta.12')
    expect(newestVersion(['0.2.0-beta.12', '0.2.0'])).toBe('0.2.0')
    expect(newestVersion([])).toBeUndefined()
  })
  it('isNewer needs both versions', () => {
    expect(isNewer('2.1.319', '2.1.318')).toBe(true)
    expect(isNewer('2.1.318', '2.1.318')).toBe(false)
    expect(isNewer(undefined, '2.1.318')).toBe(false)
    expect(isNewer('2.1.319', undefined)).toBe(false)
  })
})

describe('shortUpdateError', () => {
  const raw =
    'Cannot find latest-mac.yml in the latest release artifacts (https://github.com/Benbentwo/choo-choo/releases/download/v0.4.1-beta.94/latest-mac.yml): HttpError: 404 "method: GET url: https://github.com/Benbentwo/choo-choo/releases/download/v0.4.1-beta.94/latest-mac.yml\\n\\nPlease double check that your authentication token is correct." Headers: { "cache-control": "no-cache" } at createHttpError (/Applications/Choo Choo.app/Contents/Resources/app.asar/node_modules/builder-util-runtime/out/httpExecutor.js:53:12)'
  it('names the missing update file instead of dumping the response', () => {
    expect(shortUpdateError(raw)).toBe('The release is missing latest-mac.yml, so it can’t download here.')
  })
  it('keeps the first line and drops headers and the stack', () => {
    expect(shortUpdateError('Download failed: HttpError: 502 "Bad gateway" Headers: {} at foo (x.js:1:1)\n at bar')).toBe('Download failed (GitHub answered 502)')
    expect(shortUpdateError('net::ERR_INTERNET_DISCONNECTED\n    at SimpleURLLoaderWrapper')).toBe('net::ERR_INTERNET_DISCONNECTED')
    expect(shortUpdateError('x'.repeat(300))).toHaveLength(158)
    expect(shortUpdateError(undefined)).toBeUndefined()
  })
})

describe('canRetryDownload', () => {
  it('retries a dropped download in the app, but not a release missing its update file', () => {
    expect(canRetryDownload('net::ERR_CONNECTION_RESET')).toBe(true)
    expect(canRetryDownload('Cannot find latest-mac.yml in the latest release artifacts')).toBe(false)
  })
})

describe('updateFile', () => {
  it('is the yml electron-updater reads on each platform', () => {
    expect(updateFile('darwin')).toBe('latest-mac.yml')
    expect(updateFile('linux')).toBe('latest-linux.yml')
    expect(updateFile('win32')).toBe('latest.yml')
  })
})

describe('pickClaude', () => {
  const mine = (version?: string) => ({ path: '/usr/local/bin/claude', version })
  it('newest runs your installed claude only when it is newer than the bundled one', () => {
    expect(pickClaude('newest', mine('2.1.360'), '2.1.354')).toBe('installed')
    expect(pickClaude('newest', mine('2.1.354'), '2.1.354')).toBe('bundled')
    expect(pickClaude('newest', mine('2.1.300'), '2.1.354')).toBe('bundled')
  })
  it('newest keeps the bundled one when a version is unknown or nothing is installed', () => {
    expect(pickClaude('newest', mine(undefined), '2.1.354')).toBe('bundled')
    expect(pickClaude('newest', mine('2.1.360'), undefined)).toBe('bundled')
    expect(pickClaude('newest', undefined, '2.1.354')).toBe('bundled')
  })
  it('bundled and installed ignore versions', () => {
    expect(pickClaude('bundled', mine('9.0.0'), '2.1.354')).toBe('bundled')
    expect(pickClaude('installed', mine('1.0.0'), '2.1.354')).toBe('installed')
    expect(pickClaude('installed', undefined, '2.1.354')).toBe('bundled')
  })
})

describe('upgradeClaudeBinary', () => {
  it('moves the old bundled default to newest once', () => {
    expect(upgradeClaudeBinary({ claudeBinary: 'bundled' })).toEqual({ claudeBinary: 'newest', claudeBinaryUpgraded: true })
    expect(upgradeClaudeBinary({ claudeBinary: 'installed' })).toEqual({ claudeBinary: 'installed', claudeBinaryUpgraded: true })
  })
  it('keeps bundled when picked after the upgrade', () => {
    expect(upgradeClaudeBinary({ claudeBinary: 'bundled', claudeBinaryUpgraded: true })).toEqual({ claudeBinary: 'bundled', claudeBinaryUpgraded: true })
  })
})

describe('canUpdateInstalledClaude', () => {
  it('offers claude update when yours runs, or when newest would switch to it', () => {
    expect(canUpdateInstalledClaude({ source: 'installed' })).toBe(true)
    expect(canUpdateInstalledClaude({ source: 'bundled', choice: 'newest', installedPath: '/usr/local/bin/claude' })).toBe(true)
    expect(canUpdateInstalledClaude({ source: 'bundled', choice: 'newest' })).toBe(false)
    expect(canUpdateInstalledClaude({ source: 'bundled', choice: 'bundled', installedPath: '/usr/local/bin/claude' })).toBe(false)
  })
})
