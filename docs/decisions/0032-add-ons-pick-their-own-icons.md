# 0032: Add-ons pick their own icons

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-21 |
| Decided by | Ben asked for it (2026-12-21: add-ons should be able to use their own icons "using the favicon pack or maybe a custom image" anywhere there's a logo, such as a view under Automations, instead of the add-on mark). Claude (project thread) chose how. Amends [0009](0009-add-ons-declare-buttons-the-app-draws-them.md), which kept buttons to the app's own icons. |

## Context

Every add-on view showed the same add-on mark (three squares and a plus) in the sidebar, the pane picker and the chip above its page, so two add-ons' rows looked alike. Buttons could only use 14 of the app's icons ([0009](0009-add-ons-declare-buttons-the-app-draws-them.md)). That decision turned down add-on images because they can't follow the theme and invite look-alike icons.

The app already ships the whole Lucide icon set (ISC license) for project icons, so drawing any Lucide icon by name costs nothing extra.

## Decision

The manifest may give an `icon` for the add-on, for each view, and for each button (where it was already required). An icon is either:

1. **A Lucide icon name** (`rocket`, `square-kanban`), which the app draws itself, in the theme's colors. The 14 names buttons always had still draw the app's own icons.
2. **An image file inside the add-on** (`.svg`, `.png`, `.jpg`, `.webp`, `.gif`, a relative path with no `..`), shown with `<img>` from the add-on's own `choo-addon://` files, shown as it is.

A view's icon wins over the add-on's. When there's none, or it can't be drawn (unknown name, image that won't load), the add-on mark shows. The app window's CSP allows `choo-addon:` images for this.

## Consequences

- Add-ons are easy to tell apart in the sidebar, the pane picker, Settings and the palette, and a team add-on can carry its logo.
- An image in `<img>` can't run script (SVG scripts don't run in an image) or reach the app window, so the sandbox from [0006](0006-add-ons-are-claude-code-plugins.md) holds. Only files the add-on ships are used; no remote URLs or data URLs.
- Images don't follow the theme, so authors are pointed to Lucide names first and told to draw images that read on light and dark.
- An add-on could use an icon that looks like one of the app's. Tooltips still say "From the X add-on" and buttons still sit only in the named places, so this is no worse than an add-on picking the app's own names, which it always could.

## Alternatives considered

- **Grow the app's own icon list**: keeps everything consistent, but every new icon would need an app release, and logos stay impossible.
- **Tint SVG images with the theme color (CSS mask)**: follows the theme, but flattens a multi-color logo to one color, which is often the reason to ship an image.
- **Remote image URLs**: would let an add-on track when the app is open, and the app window's CSP would have to allow any host.
