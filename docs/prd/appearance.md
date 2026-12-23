# PRD: Appearance

| | |
|---|---|
| Status | Shipped (PR #15; brand kit PR #17; custom theme) |
| Requested by | Ben, 2026-11-06 |
| Last updated | 2026-12-22 |

## Problem

People spend all day in this window. They want it to look the way they like, and Choo Choo needs its own brand rather than borrowing Conductor's look.

## Goals

- Themes, accent color, interface size, density, fonts and reduced motion, all applied live.
- Choo Choo's brand theme and accent as the default.

## User experience

Settings > Appearance:

- **Theme**: Choo Choo (dark), Choo Choo Light, Dark, Light, Midnight, Graphite, Forest, Plum, Cyber Wave (from Warp), Paper, System (follows macOS, using the Choo Choo pair), or Custom.
- **Custom theme** ("Build your own" until first used, then "Custom"): clicking it closes Settings, shows a workspace (the current one, else the most recent), and docks a color palette to the right of the window, so each change shows on the real app. The first time, it copies the theme on screen. The palette has a color picker and a hex field per token (background, panels, sidebar, raised, hover, lines, text, muted and faint text, added, removed, code blocks, scrollbar), "Start from" to copy any built-in theme, Done, and Back to Appearance settings. While Custom is selected, Settings shows an Edit colors button that reopens it. Light or dark (syntax colors, accent shade, native chrome) follows the background color. The colors are kept when another theme is picked and when Reset appearance runs.
- **Accent**: Choo Choo Orange (default), Sky, Blue, Violet, Pink, Orange, Amber, Green, Teal, Cyber Wave Magenta, or any `#rrggbb`.
- **Size** (interface zoom), **density** (comfortable or compact).
- **UI font**: Manrope (bundled, default), System, Inter, Rounded, Serif. **Code font**: JetBrains Mono (bundled, default), SF Mono, Fira Code, Menlo.
- **Reduce motion**.
- **Chat format**: Full shows every tool call as its own row. Compact (default) folds each stretch of Claude's work (the tool calls up to the last one before Claude answers, and Claude's notes between them) into one collapsed Working row with a count of tool calls and failures; while it runs, the row shows the latest call and a spinner. Opening it shows the steps as in Full. Claude's answer, plan approvals and orchestrator routing stay in view. Not to be confused with Claude Code's output styles.
- **Chat width**: Standard (default) keeps messages in a centered reading column. Full stretches the messages and the message box across the whole pane, for wide windows, code and tables. At either width, long lines in a chat's code blocks wrap instead of scrolling sideways; copying a block still gives the original lines.

## Requirements

1. All colors and font stacks live in `src/shared/themes.ts`. Re-skin there, not in `styles.css`.
2. Appearance is cached so the first paint uses the saved theme (no flash).
3. Each accent has a dark and a light variant with readable contrast.
4. A custom theme is stored as `customTheme` in settings and resolved by `resolveTheme` in both processes; missing or invalid colors fall back to Choo Choo's. While the palette is open, colors apply to the document on the next animation frame without going through the store, and are saved 400 ms after the last change (and on close), so dragging a picker stays smooth.
5. The chat format only changes how the chat is drawn, never what Claude sees. Grouping lives in `src/renderer/src/chatGroups.ts`.

## Design

`src/shared/themes.ts` (`THEMES`, accents, fonts, `DEFAULT_APPEARANCE`, `resolveTheme`), `src/renderer/src/appearance.ts` and `appearanceCache.ts`, `components/Appearance.tsx`, `components/ThemeEditor.tsx` (custom theme palette). `src/renderer/src/chatWidth.ts` gives the chat column's width to the chat, the composer and the remote-session panels so their edges line up. Brand assets in `docs/brand/`; logo component `BrandMark.tsx`; app icon `resources/icon.icns`. Fonts are bundled under OFL in `src/renderer/src/assets/fonts`.

## Testing

`test/themes.test.ts`, `test/chatGroups.test.ts`.

## Future work

- DMG background art (not in the brand kit).
- Ben wants to keep iterating on the branding.
