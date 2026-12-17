import test from "node:test";
import assert from "node:assert/strict";
import { getNigeriaDate, getNigeriaDayWindow } from "../lib/date.mjs";

test("uses the Africa/Lagos calendar date", () => {
  assert.equal(getNigeriaDate(new Date("2026-12-17T22:30:00.000Z")), "2026-12-17");
  assert.equal(getNigeriaDate(new Date("2026-12-17T23:30:00.000Z")), "2026-12-18");
});

test("starts the activity window at Nigeria midnight", () => {
  const window = getNigeriaDayWindow(new Date("2026-12-17T22:55:00.000Z"));
  assert.equal(window.date, "2026-12-17");
  assert.equal(window.since.toISOString(), "2026-12-16T23:00:00.000Z");
  assert.equal(window.until.toISOString(), "2026-12-17T22:55:00.000Z");
});

test("manual runs collect from local midnight through the current instant", () => {
  const window = getNigeriaDayWindow(new Date("2026-12-17T08:06:00.000Z"));
  assert.equal(window.date, "2026-12-17");
  assert.equal(window.since.toISOString(), "2026-12-16T23:00:00.000Z");
  assert.equal(window.until.toISOString(), "2026-12-17T08:06:00.000Z");
});
