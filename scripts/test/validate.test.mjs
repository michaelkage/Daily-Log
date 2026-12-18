import test from "node:test";
import assert from "node:assert/strict";
import { validateActivitySnapshot } from "../lib/validate.mjs";

const validSnapshot = () => ({
  schema_version: 1,
  generated_at: "2026-12-17T10:00:00.000Z",
  owner: "michaelkage",
  window: { since: "2026-12-16T00:00:00.000Z", until: "2026-12-17T23:59:59.999Z", timezone: "Africa/Lagos" },
  total_events: 1,
  events: [{
    id: "michaelkage/Daily-Log:commit:abc123",
    type: "commit",
    repository: "michaelkage/Daily-Log",
    title: "Improve activity collection",
    occurred_at: "2026-12-17T09:00:00.000Z",
    actor: "michaelkage",
    url: "https://github.com/michaelkage/Daily-Log/commit/abc123",
    metadata: { sha: "abc123" },
  }],
});

test("accepts a valid activity snapshot", () => {
  assert.deepEqual(validateActivitySnapshot(validSnapshot()), { valid: true, errors: [] });
});

test("rejects unsupported versions, malformed timestamps and count drift", () => {
  const payload = validSnapshot();
  payload.schema_version = 9;
  payload.generated_at = "yesterday";
  payload.total_events = 8;
  const result = validateActivitySnapshot(payload);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.includes("schema_version")));
  assert.ok(result.errors.some((error) => error.includes("generated_at")));
  assert.ok(result.errors.some((error) => error.includes("total_events")));
});

test("rejects duplicate event IDs, unsupported types and invalid URLs", () => {
  const payload = validSnapshot();
  payload.events.push({ ...payload.events[0], type: "push", url: "javascript:alert(1)" });
  payload.total_events = 2;
  const result = validateActivitySnapshot(payload);
  assert.ok(result.errors.some((error) => error.includes("duplicated")));
  assert.ok(result.errors.some((error) => error.includes("unsupported")));
  assert.ok(result.errors.some((error) => error.includes("HTTPS URL")));
});

test("rejects reversed collection windows and invalid repository identities", () => {
  const payload = validSnapshot();
  payload.window.since = "2026-12-18T00:00:00.000Z";
  payload.repository = "invalid";
  payload.events[0].repository = "not-a-repository";
  const result = validateActivitySnapshot(payload);
  assert.ok(result.errors.some((error) => error.includes("must not be after")));
  assert.ok(result.errors.some((error) => error.includes("repository")));
});

test("reports a useful error for non-object input", () => {
  assert.deepEqual(validateActivitySnapshot(null), { valid: false, errors: ["Snapshot must be a JSON object."] });
});
