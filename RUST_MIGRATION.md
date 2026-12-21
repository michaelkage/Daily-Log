# Rust migration

## Scope of this slice

This workspace introduces the typed native foundation without replacing the production Node.js workflows. The existing version-1 activity snapshot remains the interchange contract:

- `schema_version`, `generated_at`, `owner`, and `window`
- `total_events` and the normalized `events` array
- Optional `collection` status, including partial repository failures
- Event kinds serialized as `commit`, `pull_request`, `issue`, and `release`

## Workspace

- `daily-log-core`: snapshot/event types and validation.
- `daily-log-analytics`: single-pass aggregation using typed hash-map keys and fixed weekday/hour counters.
- `daily-log-github`: bounded authenticated REST client, Link-header pagination, rate-limit-aware retries, and typed account repository discovery.
- `daily-log-collector`: concurrent collection of commits, pull requests, issues, and releases with normalized activity events and per-repository failure reporting.
- `daily-log`: native CLI for snapshot validation and aggregation.

## Commands

```sh
cargo run --release -p daily-log -- validate data/activity/YYYY/MM/YYYY-MM-DD.json
cargo run --release -p daily-log -- aggregate data/activity/YYYY/MM/YYYY-MM-DD.json --timezone Africa/Lagos
GITHUB_TOKEN=... cargo run --release -p daily-log -- discover
GITHUB_TOKEN=... cargo run --release -p daily-log -- collect --since 2026-12-21T00:00:00Z --until 2026-12-21T23:59:59Z --timezone Africa/Lagos --output data/activity/2026/12/2026-12-21.json
cargo bench -p daily-log-analytics
```

## Performance decisions

The aggregation loop parses no JSON, creates no serialized composite keys, and does not rescan events per repository. Hash maps are pre-sized conservatively and keyed by borrowed repository strings. The output owns strings only at the serialization boundary. Weekday and hour buckets use fixed arrays.

No custom allocator, unsafe code, SIMD, lock-free queue, or FFI is introduced without a measured bottleneck. GitHub collection is network-bound and remains isolated in `daily-log-github`. Requests use a shared semaphore, bounded retries, GitHub rate-limit reset headers, and complete Link-header pagination with a hard page ceiling.

## Compatibility and rollout

This is an additive shadow implementation. Do not switch scheduled workflows to Rust until fixture-based parity tests cover normalization, timezone boundaries, lifecycle/focus analytics, partial collection preservation, and report generation. The Node.js implementation remains the production fallback during migration.
