import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The commit the app is built from, shown with comments sent from the app (src/main/uiComment.ts).
function buildCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8'
    }).trim()
  } catch {
    return (process.env.GITHUB_SHA ?? '').slice(0, 7)
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: {
      __BUILD_COMMIT__: JSON.stringify(buildCommit()),
      // The Slack app this build signs in with (docs/slack-app.md). A client ID is not a secret; empty
      // means people paste their own in Settings > Integrations.
      __SLACK_CLIENT_ID__: JSON.stringify(process.env.CHOO_CHOO_SLACK_CLIENT_ID ?? '')
    },
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: { '@shared': resolve('src/shared') } },
    plugins: [react(), tailwindcss()]
  }
})
