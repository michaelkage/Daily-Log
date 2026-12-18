import test from "node:test";
import assert from "node:assert/strict";
import { summarizeSnapshotQuality } from "../lib/quality.mjs";
const snapshot = (date, generated_at, failures = []) => ({ date, generated_at, collection: { failures } });
test("reports healthy complete and fresh snapshot coverage", () => {
  const q = summarizeSnapshotQuality(["2026-12-16", "2026-12-17"], [snapshot("2026-12-16", "2026-12-17T10:00:00.000Z"), snapshot("2026-12-17", "2026-12-17T11:00:00.000Z")], { now: new Date("2026-12-17T12:00:00.000Z") });
  assert.equal(q.status, "healthy"); assert.equal(q.coverage_percent, 100); assert.equal(q.freshness, "fresh"); assert.equal(q.missing_dates.length, 0);
});
test("reports missing and partial snapshots as degraded coverage", () => {
  const q = summarizeSnapshotQuality(["2026-12-15", "2026-12-16", "2026-12-17"], [snapshot("2026-12-16", "2026-12-17T10:00:00.000Z", [{ repository: "org/repo" }])], { now: new Date("2026-12-17T11:00:00.000Z") });
  assert.equal(q.status, "degraded"); assert.equal(q.coverage_percent, 33); assert.deepEqual(q.missing_dates, ["2026-12-15", "2026-12-17"]); assert.deepEqual(q.partial_dates, ["2026-12-16"]); assert.equal(q.failed_repository_scans, 1);
});
test("marks old snapshots stale and absent snapshots unknown", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  assert.equal(summarizeSnapshotQuality(["2026-12-17"], [snapshot("2026-12-17", "2026-12-15T00:00:00.000Z")], { now }).freshness, "stale");
  const q = summarizeSnapshotQuality(["2026-12-17"], [], { now }); assert.equal(q.freshness, "unknown"); assert.equal(q.coverage_percent, 0);
});
