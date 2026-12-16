# PRD: Model providers (Gemini, Neon, Codex, Astra)

| | |
|---|---|
| Status | Shipped (0.5.1) |
| Owner | Ben |
| Requested by | Ben, 2026-12-16 |
| Last updated | 2026-12-16 |

## Problem

Choo Choo's chat framework was built around Claude models plus a single hardcoded `codex` special case scattered across main and renderer code (`chat.model === 'codex'`). People who want to run Google models (**Gemini** and **Gemini 4 Neon**) or OpenAI's **GPT-6.3 Astra** alongside **Codex** and Claude in the same worktree-and-chat workflow had no way to pick or run them, and adding another provider meant hunting down dozens of ad-hoc `codex` checks.

## Goals

- Support **Gemini**, **Neon** (`gemini-4-neon`), **Codex**, and **Astra** (`gpt-6.3-astra`) inside Choo Choo's existing chat, worktree, diff, plan-mode, and stop framework.
- Follow the same official-CLI access pattern Choo Choo uses for Claude: shell out to unmodified official CLIs (`gemini`, `codex`) with the person's own sign-in, plus optional API key overrides in Settings.
- Group models cleanly by provider (**Claude**, **Google**, **OpenAI**) in every model picker (composer, new workspace, Settings, and project role pickers).
- Replace hardcoded `chat.model === 'codex'` checks with a single shared provider/model registry so future providers plug into one place.

## Non-goals

- Implementing Choo Choo's own Google or OpenAI OAuth login flows or bundling third-party provider SDKs/proxies (each provider uses its own official CLI login or an optional API key).
- Running project orchestrators, project threads, Remote Control, Claude desktop, or Claude Code-specific features (`/goal`, fast mode, output styles, Claude transcript usage graphs) on non-Claude CLIs.
- Subscription-limit polling for Google Gemini CLI (OpenAI Codex limits already read from local rollout logs).

## User experience

1. **Model pickers:** Every model selector groups models under **Claude** (Opus, Fable, Sonnet, Haiku), **Google** (Gemini, Neon), and **OpenAI** (Codex, Astra).
2. **Running turns:** Picking Gemini, Neon, Codex, or Astra in any workspace chat streams assistant text, tool calls (normalized into Choo Choo's standard `Bash`, `Read`, `Edit`, `Write`, `Glob`, `Grep`, `WebSearch`, `WebFetch` cards), errors, and final duration/status inside the same chat view. Plan mode runs read-only (`--approval-mode plan` on Gemini CLI, `-s read-only` on Codex CLI), images and extra folders (`--include-directories` / `--add-dir`) pass through, and Stop escalates `SIGINT` -> `SIGKILL` cleanly.
3. **Resuming sessions:** Each chat remembers its `geminiSessionId` (for Google) and `codexThreadId` (for OpenAI) and resumes automatically across turns. The workspace menu's **Copy resume command** copies `gemini --resume <id>` or `codex resume <id>` as appropriate.
4. **Authentication & Settings:** Settings > General includes optional **Gemini API key** and **OpenAI API key** fields below **Anthropic API key**. Without a key, each CLI uses its own sign-in (`gemini`, `codex login`). Auth failures show a clear provider-specific hint.

## Requirements

1. Single shared catalog in `src/shared/models.ts` defining `ModelProvider`, `ModelId`, `MODEL_IDS`, `PROVIDERS`, `MODEL_LIST`, `MODEL_GROUPS`, and helpers (`providerOfModel`, `isClaudeModel`, `modelName`, `cliModelId`).
2. Unified CLI runner interface (`src/main/cliProvider.ts`, `src/main/provider.ts`) dispatching `'google'` to `src/main/gemini.ts` and `'openai'` to `src/main/codex.ts`, with shared temp-image writing, cross-platform CLI resolution (`cliSpawnPlan`), and provider-specific `providerAuthHint`.
3. `src/main/gemini.ts` invokes `gemini --output-format stream-json --approval-mode <plan|auto_edit|yolo>` (passing `-m gemini-4-neon` for Neon, `--include-directories` for extra folders and temp image dirs, `--resume <sessionId>` for existing sessions, and stdin on Windows `.cmd` shims) and parses JSONL `init`, `message` (delta and full), `tool_use`, `tool_result`, `error`, and `result` events. It sets `GEMINI_CLI_TRUST_WORKSPACE=true`: headless Gemini CLI refuses to run in a folder it hasn't been told to trust, and every workspace is a new folder.
4. `src/main/codex.ts` invokes `codex exec --json` with `-m gpt-6.3-astra` for Astra and `--add-dir` for extra directories, keeping runtime flags ahead of `resume <threadId>`.
5. `src/main/agent.ts` dispatches all non-Claude models through `runCliProvider`, persists `geminiSessionId` / `codexThreadId`, records `reportedModel` via `onModelReported`, and surfaces `providerAuthHint` on auth errors.
6. `Settings` adds optional `geminiApiKey` and `openaiApiKey`, passed as `GEMINI_API_KEY` and `OPENAI_API_KEY` in `agentEnv` when set, with searchable entries in `SETTINGS_INDEX`.
7. Project orchestrator and thread roles continue to restrict to Claude models, while workspace roles, orchestrator `start_workspace`, and add-on `workspaces.start` accept all `MODEL_IDS`.

## Design

- **Shared (`src/shared/models.ts`, `src/shared/types.ts`, `src/shared/roleModels.ts`):** Canonical model/provider registry, `Chat.geminiSessionId`, `Settings.geminiApiKey`, `Settings.openaiApiKey`.
- **Main (`src/main/cliProvider.ts`, `src/main/provider.ts`, `src/main/gemini.ts`, `src/main/codex.ts`, `src/main/agent.ts`, `src/main/index.ts`):** Acyclic CLI provider layer with shared spawn/image/auth helpers; `index.ts` injects optional provider API keys into `agentEnv` and checks `isClaudeModel` everywhere instead of `'codex'`.
- **Renderer (`Composer.tsx`, `NewWorkspace.tsx`, `Modals.tsx`, `RoleModels.tsx`, `Center.tsx`, `ChatView.tsx`, `RightPanel.tsx`, `ContextRing.tsx`, `ContinueWork.tsx`, `store.ts`, `settingsSearch.ts`):** Grouped model menus (`MODEL_GROUPS` / `<optgroup>`), Settings API key inputs, provider-aware resume commands and labels.

## Compliance, privacy and security

- Claude access is unchanged and continues to follow [decision 0001](../decisions/0001-official-claude-access-only.md).
- Google and OpenAI follow the same principle: unmodified official CLIs (`@google/gemini-cli`, `@openai/codex`) using the person's own CLI sign-in or optional user-supplied API key.
- Optional API keys live only in the local `state.json` settings file (same storage as `anthropicApiKey`), are passed only to spawned agent subprocess environments, and are never included in transcripts, shares, or logs.

## Testing

- Unit tests in `test/models.test.ts`, `test/gemini.test.ts`, `test/codex.test.ts`, `test/roleModels.test.ts`, `test/conductorImport.test.ts`, and `test/settingsSearch.test.ts`.
- Typecheck (`npm run typecheck`) and full Vitest suite (`npm test`).
- README GIF and What's new highlight recorded with `scripts/demo/record.cjs model-providers`, which puts a stand-in `gemini` (`scripts/demo/bin/gemini`) on `PATH`.

## Rollout

- On by default as soon as the build ships.
- Existing `state.json` saves need no migration: `DEFAULT_SETTINGS` supplies empty strings for `geminiApiKey` and `openaiApiKey`, and existing `codexThreadId` fields remain untouched.

## Open questions

- Whether Gemini CLI should expose an explicit thinking-level flag once Google standardizes a CLI flag across `gemini` releases.

## Future work

- Subscription limit / usage history tracking for Google Gemini CLI alongside Claude and Codex.
- Mid-turn steering or queueing for non-Claude CLIs if their headless JSON protocols add streaming stdin input.
