# 0030: Re-run Mac jobs that never get a runner, alternating Apple silicon and Intel

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-16 |
| Decided by | Ben (keep things moving, add no vulnerabilities), Claude |

## Context

GitHub's hosted macOS runners ran short in December 2026. A job that waits about 15 minutes without a runner is cancelled with "The job was not acquired by Runner of type hosted even after multiple attempts" and "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times". Betas `v0.5.1-beta.151` to `.153` never built, and PRs sat without the required `check` job until someone re-ran them by hand.

## Decision

- The Mac jobs in CI, Beta, Release and Preview run on `macos-latest` (Apple silicon) on odd attempts and `macos-15-intel` on even ones. Both build, sign and notarize both CPUs, so either produces the same files. The signing check runs the bundled Claude binary for the runner's own CPU.
- [Retry runner shortages](../../.github/workflows/runner-retry.yml) re-runs a Beta or CI run when every job that failed or was cancelled carries the "not acquired" annotation, up to 6 attempts. It runs when those workflows finish and every 20 minutes as a safety net.
- It also re-runs a run whose only failure is signing that got no answer from Apple's timestamp server ("A timestamp was expected but was not found"), which failed beta `0.5.1-beta.166.2`.
- It never re-runs a run whose branch has newer commits, a run another run of the same commit replaced, a run from a fork, or a run with any other failure. It checks nothing out and runs no repository code; its token can re-run workflows and read checks, nothing else.

## Consequences

- Betas and required checks recover on their own; a re-run beta is versioned like `0.5.1-beta.154.2`.
- When the Intel runner image retires, change `macos-15-intel` in the four workflows to its successor.
- Real failures still need a person: the workflow leaves them alone.

## Alternatives considered

- **Larger or self-hosted Mac runners**: cost money or need a machine to keep up; not worth it for a queue problem.
- **Intel only**: Intel runners are on their way out, and Apple silicon is usually faster when it's free.
