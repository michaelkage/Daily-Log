<!-- START -->
## 📊 Engineering Dashboard

![Total logs](https://img.shields.io/badge/logs-84-2563eb?style=flat-square)
![Current streak](https://img.shields.io/badge/current%20streak-0%20days-16a34a?style=flat-square)

Public engineering journal — experiments, shipped work, lessons, and next steps.

Automated activity capture runs daily at 23:55 Africa/Lagos, grouping events by the Nigeria calendar day.

### Recent entries

| Date (Africa/Lagos) | Highlight | Tags |
|---|---|---|
| [2026-12-30](logs/2026/12/2026-12-30.md) | 7 repositories active · 137 events | — |
| [2026-12-26](logs/2026/12/2026-12-26.md) | 4 repositories active · 100 events | — |
| [2026-12-24](logs/2026/12/2026-12-24.md) | 4 repositories active · 289 events | — |
| [2026-12-23](logs/2026/12/2026-12-23.md) | 2 repositories active · 228 events | — |
| [2026-12-22](logs/2026/12/2026-12-22.md) | 3 repositories active · 28 events | `#8` |
| [2026-12-21](logs/2026/12/2026-12-21.md) | 3 repositories active · 63 events | — |
| [2026-12-18](logs/2026/12/2026-12-18.md) | 3 repositories active · 15 events | — |
| [2026-12-17](logs/2026/12/2026-12-17.md) | 4 repositories active · 79 events | — |
| [2026-12-16](logs/2026/12/2026-12-16.md) | 2 repositories active · 20 events | — |
| [2026-12-15](logs/2026/12/2026-12-15.md) | No GitHub activity recorded | — |

### Archive

Browse the complete history in [logs/](logs/) and weekly reviews in [weekly/](weekly/). Monthly engineering reviews are archived in [monthly/](monthly/). Historical snapshots can be regenerated with the [backfill workflow](../../actions/workflows/backfill.yml).

### Portfolio integration

Fetch [latest.json](latest.json) for the latest highlight, entry URL, total log count, and current streak. This file is generated alongside the dashboard for portfolio integrations.

### Capture a day

[Open a Daily Log issue](../../issues/new?template=daily-log.yml) to record your progress without editing Markdown by hand.

### Application architecture

The automation publishes versioned activity snapshots under data/activity/ and static dashboard datasets under docs/data/. Commits and releases use their source timestamps; pull request and issue activity uses GitHub event IDs, event timestamps, and the actual event actor rather than the item's opener or last-updated timestamp. Repeated source events are deduplicated across overlapping snapshots. The website reads these generated files rather than making fan-out requests to the unauthenticated GitHub API. The public pages include [Activity](https://michaelkage.github.io/Daily-Log/), [Repositories](https://michaelkage.github.io/Daily-Log/repositories.html), and [Analytics](https://michaelkage.github.io/Daily-Log/analytics.html).

Core settings live in [daily-log.config.json](daily-log.config.json). Africa/Lagos is the authoritative journal timezone.

### Configuration

Set the repository variable `GH_ACTIVITY_REPOS` to a comma- or newline-separated list of `owner/repository` names to include activity from other repositories. For private or cross-repository access, add a `GH_ACTIVITY_TOKEN` Actions secret with read access to those repositories. Without it, activity collection uses the workflow's repository-scoped token.

<!-- END -->

## About

This repository documents daily engineering progress and lessons learned, building in public one commit at a time.

_Repository established February 3, 2026. The original launch notes remain in the repository history._
