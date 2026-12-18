import test from "node:test";
import assert from "node:assert/strict";
import { aggregateActivity, buildHistoricalTrends } from "../lib/analytics.mjs";

test("aggregates event dimensions using the configured timezone", () => {
  const result = aggregateActivity([
    { type: "commit", repository: "owner/a", occurred_at: "2026-12-16T23:30:00.000Z" },
    { type: "pull_request", repository: "owner/a", occurred_at: "2026-12-17T00:15:00.000Z" },
    { type: "issue", repository: "owner/b", occurred_at: "2026-12-17T13:00:00.000Z" },
  ], "Africa/Lagos");
  assert.deepEqual(result.by_type, { commit: 1, pull_request: 1, issue: 1, release: 0 });
  assert.deepEqual(result.by_day, [{ date: "2026-12-17", count: 3 }]);
  assert.deepEqual(result.by_repository, [{ repository: "owner/a", count: 2 }, { repository: "owner/b", count: 1 }]);
  assert.deepEqual(result.by_hour, [{ hour: 0, count: 1 }, { hour: 1, count: 1 }, { hour: 14, count: 1 }]);
  assert.deepEqual(result.by_weekday, [{ weekday: "Thursday", count: 3 }]);
  assert.equal(result.by_repository_type.length, 3);
});

test("ignores malformed events and breaks ties deterministically", () => {
  const result = aggregateActivity([
    null,
    { type: "commit", repository: "owner/z", occurred_at: "not-a-date" },
    { type: "commit", repository: "owner/b", occurred_at: "2026-01-01T12:00:00Z" },
    { type: "commit", repository: "owner/a", occurred_at: "2026-01-01T12:00:00Z" },
  ]);
  assert.deepEqual(result.by_repository.map(item => item.repository), ["owner/a", "owner/b"]);
  assert.equal(result.by_day.length, 1);
});

test("rejects invalid aggregation arguments", () => {
  assert.throws(() => aggregateActivity(null), /events must be an array/);
  assert.throws(() => aggregateActivity([], ""), /timezone/);
});

test("builds timezone-aware weekly and monthly periods with completed-period comparisons", () => {
  const events = [
    { occurred_at: "2026-11-30T23:30:00Z" },
    { occurred_at: "2026-12-01T00:30:00Z" },
    { occurred_at: "2026-12-07T12:00:00Z" },
    { occurred_at: "2026-12-14T12:00:00Z" },
    { occurred_at: "2026-12-17T12:00:00Z" },
  ];
  const result = buildHistoricalTrends(events, "Africa/Lagos", { from: "2026-11-30", to: "2026-12-17" });
  assert.deepEqual(result.weekly.map(({ start, count, complete }) => ({ start, count, complete })), [
    { start: "2026-11-30", count: 2, complete: true },
    { start: "2026-12-07", count: 1, complete: true },
    { start: "2026-12-14", count: 2, complete: false },
  ]);
  assert.deepEqual(result.monthly.map(({ start, count, complete }) => ({ start, count, complete })), [
    { start: "2026-11-01", count: 0, complete: false },
    { start: "2026-12-01", count: 5, complete: false },
  ]);
  assert.deepEqual(result.comparisons.week, {
    current: { start: "2026-12-07", end: "2026-12-13", count: 1 },
    previous: { start: "2026-11-30", end: "2026-12-06", count: 2 },
    change: -1,
    change_percent: -50,
  });
  assert.equal(result.comparisons.month, null);
});

test("period comparisons handle zero baselines and sparse activity", () => {
  const result = buildHistoricalTrends([
    { occurred_at: "2026-10-01T12:00:00Z" },
    { occurred_at: "2026-12-01T12:00:00Z" },
  ], "UTC", { from: "2026-10-01", to: "2026-12-31" });
  assert.equal(result.monthly.length, 3);
  assert.equal(result.comparisons.month.change, 1);
  assert.equal(result.comparisons.month.change_percent, null);
  assert.equal(result.weekly.every((period) => period.count >= 0), true);
});

test("rejects invalid historical trend ranges", () => {
  assert.throws(() => buildHistoricalTrends([], "UTC", { from: "2026-02-30", to: "2026-03-01" }), /valid ordered/);
  assert.throws(() => buildHistoricalTrends([], "UTC", { from: "2026-03-02", to: "2026-03-01" }), /valid ordered/);
});

test("builds repository-level weekly and monthly activity trends", () => {
  const result = buildHistoricalTrends([
    { repository: "owner/a", occurred_at: "2026-11-30T12:00:00Z" },
    { repository: "owner/a", occurred_at: "2026-12-01T12:00:00Z" },
    { repository: "owner/b", occurred_at: "2026-12-02T12:00:00Z" },
    { repository: "owner/b", occurred_at: "2026-12-08T12:00:00Z" },
  ], "UTC", { from: "2026-11-30", to: "2026-12-17" });
  assert.deepEqual(result.repository_weekly.map(item => ({
    repository: item.repository,
    counts: item.periods.map(period => period.count),
  })), [
    { repository: "owner/a", counts: [2, 0, 0] },
    { repository: "owner/b", counts: [1, 1, 0] },
  ]);
  assert.deepEqual(result.repository_monthly.map(item => ({
    repository: item.repository,
    counts: item.periods.map(period => period.count),
  })), [
    { repository: "owner/a", counts: [1, 1] },
    { repository: "owner/b", counts: [0, 2] },
  ]);
});


test("includes per-repository event composition in weekly and monthly periods", () => {
  const result = buildHistoricalTrends([
    { repository: "owner/a", type: "commit", occurred_at: "2026-11-30T12:00:00Z" },
    { repository: "owner/a", type: "pull_request", occurred_at: "2026-12-01T12:00:00Z" },
    { repository: "owner/a", type: "issue", occurred_at: "2026-12-02T12:00:00Z" },
    { repository: "owner/a", type: "commit", occurred_at: "2026-12-08T12:00:00Z" },
  ], "UTC", { from: "2026-11-30", to: "2026-12-17" });
  const weekly = result.repository_weekly.find(item => item.repository === "owner/a");
  assert.deepEqual(weekly.periods.map(period => period.by_type), [
    { commit: 1, pull_request: 1, issue: 1, release: 0 },
    { commit: 1, pull_request: 0, issue: 0, release: 0 },
    { commit: 0, pull_request: 0, issue: 0, release: 0 },
  ]);
  const monthly = result.repository_monthly.find(item => item.repository === "owner/a");
  assert.deepEqual(monthly.periods.map(period => period.by_type), [
    { commit: 1, pull_request: 0, issue: 0, release: 0 },
    { commit: 1, pull_request: 1, issue: 1, release: 0 },
  ]);
});
