import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared') } },
  test: {
    include: ['test/**/*.test.ts'],
    // Starting git is several times slower on Windows, and some tests start it dozens of times.
    testTimeout: process.platform === 'win32' ? 30_000 : 5_000,
    // Tests make their own git repos and compare file contents: keep Git for Windows' default
    // line-ending conversion (core.autocrlf) out of them.
    env: { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.autocrlf', GIT_CONFIG_VALUE_0: 'false' }
  }
})
