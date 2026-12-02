# PRD: Show more of the file around a diff

| | |
|---|---|
| Status | Shipped (PR #185) |
| Owner | Choo Choo maintainers |
| Requested by | Ben, 2026-12-02 (in-app comment) |
| Last updated | 2026-12-02 |

## Problem

A code diff shows each change with three lines around it. To see the function a hunk sits in, or the config block above it, you had to leave the diff and open the file. Ben: "there should be an up arrow here to reveal more of the file that is 'not part of the PR' but could be relevant to what i'm reviewing. Github has functionality like this to copy."

## Goals

- From the diff, show the unchanged lines above any hunk and after the last one, a few at a time, as on GitHub.

## Non-goals

- Commenting on lines shown this way. Comments stay on the diff's own lines.
- Expanding in the "Since your review" interdiff or the Markdown preview.
- Expanding downward from the bottom of a hunk into the gap below it. The next hunk's up arrow covers the same lines.

## User experience

- A hunk header (`@@ -56,6 +56,32 @@ …`) with unchanged lines above it shows an up arrow in its line-number gutter. Each click shows 20 more of those lines, closest to the hunk first. When none are left, the header goes away and the code reads straight on.
- Below the last hunk, a row with a down arrow shows the rest of the file 20 lines at a time.
- The arrow's tooltip says how many lines it will show. Shown lines have line numbers and syntax colors but no green or red.
- Switching files, or turning "Since your review" on or off, hides them again.

## Requirements

1. The up arrow appears only when there are hidden lines above the hunk. Once the whole file is loaded, the down arrow appears only when there are hidden lines after the last hunk.
2. One click shows at most 20 lines.
3. Shown lines are the file at the same two versions as the diff, so line numbers match.

## Design

- The up arrows come from the hunk headers alone (`headerGaps`), so nothing extra loads until you click. The down arrow shows until the whole file is in, then only if lines follow the last hunk.
- The first click loads the same diff again with the whole file as context (`getFileDiff(ws, file, true)`, already used by the Markdown preview); it refreshes with the diff from then on.
- `diffGaps` (`src/renderer/src/diffContext.ts`) matches each diff row to its row in the whole-file diff and returns the context rows between hunks, keyed by hunk, plus those after the last hunk. If the two diffs disagree (the file changed between the two loads) it returns nothing rather than wrong lines.
- Shown lines are kept per hunk, keyed by the hunk's old-side start so they stay with their hunk while an agent edits the file, and reset with the file.

## Compliance, privacy and security

No Claude access, no network, nothing leaves the machine. It runs the same local `git diff` the view already runs.

## Testing

`test/diffContext.test.ts` covers the gaps above hunks and after the last one, a hunk that adds lines (old and new numbers apart), a whole-file hunk, diffs that disagree, the whole-file diff not loaded yet, and gap counts from hunk headers. Manual: `npm run dev`, open a changed file in the middle of a long file from Changes, click the arrow on its hunk header.

## Rollout

On by default, no setting.

## Open questions

- None.

## Future work

- Expand down from a hunk and "show all" for a gap, as GitHub has.
