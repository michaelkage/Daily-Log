import test from "node:test";
import assert from "node:assert/strict";
import { aggregateActivity } from "../lib/analytics.mjs";

test("aggregates event dimensions using the configured timezone", () => {
  const result = aggregateActivity([
    { type: "commit", repository: "owner/a", occurred_at: "2026-12-16T23:30:00.000Z" },
    { type: "pull_request", repository: "owner/a", occurred_at: "2026-12-17T00:15:00.000Z" },
    { type: "issue", repository: "owner/b", occurred_at: "2026-12-17T13:00:00.000Z" },
  ], "Africa/Lagos");
  assert.deepEqual(result.by_type, { commit: 1, pull_request: 1, issue: 1, release: 0 });
  assert.deepEqual(result.by_day, [{ date: "2026-12-17", count: 2 }, { date: "2026-12-17", count: 1 }].filter((item, index, all) => index === 0 || item.date !== all[index - 1].date));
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
