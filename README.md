<!-- START -->
## 📊 Engineering Dashboard

![Total logs](https://img.shields.io/badge/logs-36-2563eb?style=flat-square)
![Current streak](https://img.shields.io/badge/current%20streak-14%20days-16a34a?style=flat-square)

Public engineering journal — experiments, shipped work, lessons, and next steps.
Automated activity capture runs daily at 23:55 Africa/Lagos, grouping events by the Nigeria calendar day.

### Recent entries

| Date (Africa/Lagos) | Highlight | Tags |
|---|---|---|
| [2026-12-17](logs/2026/12/2026-12-17.md) | 7 repositories active · 31 GitHub events | — |
| [2026-12-16](logs/2026/12/2026-12-16.md) | No GitHub activity recorded | — |
| [2026-12-15](logs/2026/12/2026-12-15.md) | No GitHub activity recorded | — |
| [2026-12-14](logs/2026/12/2026-12-14.md) | No GitHub activity recorded | — |
| [2026-12-13](logs/2026/12/2026-12-13.md) | No GitHub activity recorded | — |
| [2026-12-12](logs/2026/12/2026-12-12.md) | 1 repository active · recent commits captured | — |
| [2026-12-11](logs/2026/12/2026-12-11.md) | No GitHub activity recorded | — |
| [2026-12-10](logs/2026/12/2026-12-10.md) | No GitHub activity recorded | — |
| [2026-12-09](logs/2026/12/2026-12-09.md) | No GitHub activity recorded | — |
| [2026-12-08](logs/2026/12/2026-12-08.md) | No GitHub activity recorded | — |
### Archive

Browse the complete history in [logs/](logs/), weekly reviews in [weekly/](weekly/), and monthly reviews in [monthly/](monthly/).

### Portfolio integration

Fetch [latest.json](latest.json) for the latest highlight, entry URL, total log count, and current streak. This file is generated alongside the dashboard for portfolio integrations.

### Capture a day

[Open a Daily Log issue](../../issues/new?template=daily-log.yml) to record your progress without editing Markdown by hand.

### Application architecture\n\nThe automation publishes versioned activity snapshots under [data/activity/](data/activity/) and static dashboard datasets under [docs/data/](docs/data/). The website reads generated JSON instead of making unauthenticated GitHub API fan-out requests. Explore the [Activity dashboard](https://michaelkage.github.io/Daily-Log/), [Repository explorer](https://michaelkage.github.io/Daily-Log/repositories.html), and [Engineering analytics](https://michaelkage.github.io/Daily-Log/analytics.html).\n\nCore settings live in [daily-log.config.json](daily-log.config.json). Africa/Lagos is the authoritative journal timezone. Historical snapshots can be regenerated with the [backfill workflow](../../actions/workflows/backfill.yml).\n\n### Configuration

Set the repository variable `GH_ACTIVITY_REPOS` to a comma- or newline-separated list of `owner/repository` names to include activity from other repositories. For private or cross-repository access, add a `GH_ACTIVITY_TOKEN` Actions secret with read access to those repositories. Without it, activity collection uses the workflow's repository-scoped token.

<!-- END -->

## About

This repository documents daily engineering progress and lessons learned, building in public one commit at a time.

_Repository established February 3, 2026. The original launch notes remain in the repository history._
