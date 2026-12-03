# PRD: PRs page

| | |
|---|---|
| Status | Shipped |
| Owner | Choo Choo maintainers |
| Requested by | Ben, 2026-11-09 |
| Last updated | 2026-12-02 |

## Problem

Ben: "Arc has a live folder PR review, a live folder of GitHub PRs that either you created or you need to review. Under the top left where there's Home, Create, and Search, maybe we can do a PRs section. It lists, when you click it, it shows on your homepage section, it kind of shows all the different PRs organized by repository that you're requested to review. You can click on one and there's an arrow button to open a workspace for it, where it'll open it up. Then you can use the Review button to start reviewing it."

Today, reviewing someone's PR means finding it on GitHub, then starting a workspace from the PR in the new-workspace composer, one repo at a time.

## Goals

- One place that lists every open PR waiting on your review, across all your repos, grouped by repo.
- One click from a PR to a workspace checked out on its branch, with the Review tab open.
- Your own open PRs in the same place, like Arc's live folder.

## Non-goals

- Reviewing on GitHub from the app (approve, request changes). The Review tab's findings and the PR page cover that.
- Notifications for new review requests. The sidebar count is the signal for now. PRs you already reviewed notify when they change for you ([Review updates](review-updates.md)).
- GitHub Enterprise hosts other than the one gh is signed in to.

## User experience

![PRs page](../media/prs-page.png)

- The sidebar's top list has **PRs** under Search, with a count of PRs waiting on your review.
- Clicking it shows the PRs page in the center. Filters: **To review** (default), **Mine**, **All**, each with a count. The choice is remembered.
- **To review** also lists open PRs you already reviewed, since GitHub drops the request once you review. Those carry review updates: bold with a dot and reasons when they changed for you, a grey line when an update didn't matter, and an **Updated for you** filter ([Review updates](review-updates.md)).
- PRs are grouped by repo. Within a repo they follow the Sort choice, and repos are ordered by their first PR in that order (by default, the most recently updated). Each row shows title, number, author, last update, lines added and removed, a checks dot (green, red, amber), Approved or Changes requested, and Draft.
- Each repo header has a disclosure arrow. Clicking the header folds the repo so only the header and its PR count show (the count turns accent-colored when a folded PR changed for you); clicking again unfolds it. Option-click folds or unfolds every repo. Folded repos are saved in Settings (`prsCollapsed`) and stay folded after a restart; arrow keys skip their PRs.
- Click selects a row (arrow keys move, Enter opens). The **Open →** button opens a workspace on the PR's branch and switches the right panel to **Review**, where Start review runs the reviewer. Double-click does the same. The GitHub icon opens the PR in the browser.
- If a workspace is already on that branch, the row says "workspace open" and the button reads **Go →**.
- If the repo isn't a project yet, its header says "not added"; Open clones it (through gh, into the usual repos folder), adds it, then opens the workspace.
- The list reloads every minute while the page is open, when the window gets focus, and with Refresh. The sidebar count reloads every five minutes in the background.
- Errors: no gh, or gh not signed in, shows a line saying what to run (`brew install gh`, `gh auth login`).
- **Filters** (temporary): a row of small dropdowns under the title. **Repo** and **Author** list the values in the loaded PRs with counts (Author has a find box), **Review** (not approved yet, approved, changes requested, you reviewed, you haven't reviewed), **Status** (ready, draft, checks failing, running, passing) and **Updated** (last 24 hours, 3 days, week, 30 days, over a week ago). Choices in one dropdown widen the list (alice or bob); different dropdowns narrow it. A set dropdown is highlighted and names its choice. Clicking an author's name on a row adds them. The view counts follow the filters. Filters stay while you switch pages and come back; **Reset** or a restart clears them. They are never saved.
- **Sort** (remembered): a dropdown at the right of the filter row. Recently updated (default), Least recently updated, Newest and Oldest (by PR number), Largest change and Smallest change (lines added plus removed), and Title. The choice is saved on this computer, like the view, and Reset leaves it alone.
- **Repos to watch** (saved): the cogwheel at the top right opens a list of orgs and their repos with tick boxes. Unticked ones never show on the page or in the sidebar count. Saved in Settings on this computer only (`prsHidden`), so a work laptop can leave out personal repos. The cogwheel has a dot when something is unticked.
- The last good list is saved and shown at once on start-up. When a refresh fails, the page keeps that list and says when it was loaded.
- The two lists load as separate searches of 50 PRs each, newest first (20 if GitHub times out). One query for both, 100 each with CI status, made GitHub answer HTTP 502.

## Requirements

1. List open PRs where review is requested from you (directly or through a team) and open PRs you authored, excluding archived repos.
2. Group by `owner/repo`; each PR appears once even when it matches both searches.
3. Match each PR's repo to a local project by its origin remote, and to an open workspace by branch (`pr-N` for forks).
4. Opening reuses the workspace when there is one; otherwise clones if needed, creates the workspace from the PR, and opens the Review tab. The main process checks again before creating (`createWorkspace` with a `pr` source and `reuse`, which only the PRs page and link cards pass, looks up `workspaceForPr`), so a list loaded before that workspace existed still goes to it instead of failing on "a branch named … already exists". The orchestrator and the New Workspace dialog don't pass `reuse`, so they never take over a workspace the person opened.
5. Use the person's existing gh sign-in; no new tokens.

## Design

- `src/shared/prFilters.ts`: the temporary filter dropdowns' options and matching, kept in the renderer store as `prsFilters`; and the Sort options (`SORTS`, `sortPrs`), with the choice in `localStorage` (`prs-sort`).
- `src/shared/prInbox.ts`: the GraphQL query (two aliased `search` calls), `parsePrInbox`, `groupByRepo`, `prBranch`.
- `src/main/github.ts` `prInbox()` runs `gh api graphql`. `src/main/index.ts` `loadPrInbox()` adds `repoId` and `workspaceId`; IPC `prs:inbox`, `Api.prInbox()`.
- Renderer: `store.ts` holds `prsPage`, `prInbox`, `refreshPrInbox()` and `openPrWorkspace()`; `components/PrInbox.tsx` is the page; `Sidebar.tsx` adds the nav item; `App.tsx` routes to the page and starts the background refresh.
- Workspaces are created with the existing `{ kind: 'pr' }` source, so fork PRs check out as `pr-N` like they already do.

## Compliance, privacy and security

- No Claude access involved.
- GitHub access is the gh CLI's existing sign-in. Nothing new is stored. Requests go only to GitHub.

## Testing

`test/pr-inbox.test.ts` covers parsing, de-duplication, grouping, filtering and branch names; `test/prFilters.test.ts` covers the filters and sorting. Checked in the built app under xvfb with a stub gh: listing, filters, opening a workspace on the Review tab, and the "workspace open" state.

## Rollout

On for everyone. No settings or migration.

## Future work

- A notification when a new review request arrives.
- Showing PRs from repos on other GitHub hosts gh is signed in to.
