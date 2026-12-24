import test from "node:test";
import assert from "node:assert/strict";
import { normalizeActivity, ACTIVITY_SCHEMA_VERSION, preserveFailedRepositoryEvents } from "../lib/schema.mjs";

test("normalizes all supported GitHub activity types with stable identifiers", () => {
  const result = normalizeActivity([{
    fullName: "michaelkage/example",
    commits: [{ sha: "0123456789abcdef", message: "Ship it", date: "2026-12-17T08:00:00Z", author: "michaelkage", url: "https://github.com/michaelkage/example/commit/0123456789abcdef" }],
    pulls: [{ eventId: "evt-pr-12", number: 12, title: "Feature", createdAt: "2026-12-17T08:01:00Z", actor: "michaelkage", action: "Merged", url: "https://github.com/michaelkage/example/pull/12" }],
    issues: [{ eventId: "evt-issue-8", number: 8, title: "Bug", createdAt: "2026-12-17T08:02:00Z", actor: "michaelkage", action: "Opened", url: "https://github.com/michaelkage/example/issues/8" }],
    releases: [{ title: "v1.0.0", tagName: "v1.0.0", publishedAt: "2026-12-17T08:03:00Z", author: "michaelkage", url: "https://github.com/michaelkage/example/releases/tag/v1.0.0" }],
  }], {
    owner: "michaelkage",
    generatedAt: "2026-12-17T08:04:00Z",
    window: { since: new Date("2026-12-16T23:00:00Z"), until: new Date("2026-12-17T08:04:00Z"), timezone: "Africa/Lagos" },
  });
  assert.equal(result.schema_version, ACTIVITY_SCHEMA_VERSION);
  assert.equal(result.total_events, 4);
  assert.deepEqual(new Set(result.events.map((event) => event.type)), new Set(["commit", "pull_request", "issue", "release"]));
  assert.ok(result.events.every((event) => event.id && event.repository === "michaelkage/example" && event.url));
  assert.ok(result.events.some((event) => event.id.endsWith("0123456789abcdef")));
});

test("deduplicates records by stable source identity", () => {
  const result = normalizeActivity([{
    fullName: "owner/repo",
    commits: [
      { sha: "abc123456789", message: "same", date: "2026-12-17T08:00:00Z", url: "https://github.com/owner/repo/commit/abc123456789" },
      { sha: "abc123456789", message: "same", date: "2026-12-17T08:00:00Z", url: "https://github.com/owner/repo/commit/abc123456789" },
    ],
  }], { owner: "owner", window: { since: new Date(0), until: new Date(), timezone: "UTC" } });
  assert.equal(result.total_events, 1);
});

test("retains distinct issue and pull request update events across days", () => {
  const base = { owner: "owner", window: { since: new Date(0), until: new Date(), timezone: "UTC" } };
  const result = normalizeActivity([{
    fullName: "owner/repo",
    pulls: [
      { eventId: "pr-event-1", number: 4, title: "PR", createdAt: "2026-12-16T10:00:00Z", url: "https://github.com/owner/repo/pull/4" },
      { eventId: "pr-event-2", number: 4, title: "PR", createdAt: "2026-12-17T10:00:00Z", url: "https://github.com/owner/repo/pull/4" },
    ],
    issues: [
      { eventId: "issue-event-1", number: 8, title: "Issue", createdAt: "2026-12-16T10:00:00Z", url: "https://github.com/owner/repo/issues/8" },
      { eventId: "issue-event-2", number: 8, title: "Issue", createdAt: "2026-12-17T10:00:00Z", url: "https://github.com/owner/repo/issues/8" },
    ],
  }], base);
  assert.equal(result.total_events, 4);
});

test("deduplicates the same GitHub issue event across overlapping snapshots", () => {
  const base = { owner: "owner", window: { since: new Date(0), until: new Date(), timezone: "UTC" } };
  const source = {
    fullName: "owner/repo",
    pulls: [{ eventId: "github-event-42", number: 42, title: "Merge feature", createdAt: "2026-12-17T10:00:00Z", actor: "maintainer", action: "Merged", url: "https://github.com/owner/repo/pull/42" }],
  };
  const result = normalizeActivity([source, source], base);
  assert.equal(result.total_events, 1);
  assert.equal(result.events[0].actor, "maintainer");
  assert.equal(result.events[0].occurred_at, "2026-12-17T10:00:00Z");
});

test("preserves prior events only for repositories that failed a partial collection", () => {
  const snapshot = {
    schema_version: ACTIVITY_SCHEMA_VERSION,
    total_events: 1,
    events: [{ id: "owner/ok:commit:new", repository: "owner/ok", occurred_at: "2026-12-17T12:00:00Z" }],
  };
  const previous = {
    schema_version: ACTIVITY_SCHEMA_VERSION,
    events: [
      { id: "owner/failed:commit:old", repository: "owner/failed", occurred_at: "2026-12-16T12:00:00Z" },
      { id: "owner/ok:commit:stale", repository: "owner/ok", occurred_at: "2026-12-15T12:00:00Z" },
    ],
  };
  const result = preserveFailedRepositoryEvents(snapshot, JSON.stringify(previous), [
    { repository: "owner/failed", reason: "rate limited" },
  ]);
  assert.deepEqual(result.events.map((event) => event.id), [
    "owner/ok:commit:new",
    "owner/failed:commit:old",
  ]);
  assert.equal(result.total_events, 2);
});

test("does not import prior events when previous snapshot data is invalid", () => {
  const snapshot = { schema_version: ACTIVITY_SCHEMA_VERSION, total_events: 0, events: [] };
  assert.equal(preserveFailedRepositoryEvents(snapshot, "{invalid", [
    { repository: "owner/failed", reason: "network error" },
  ]).total_events, 0);
});
