import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const dashboard = readFileSync(new URL("../../docs/index.html", import.meta.url), "utf8");
const manual = readFileSync(new URL("../../docs/how-it-works.html", import.meta.url), "utf8");

function assertInlineScriptParses(html, filename) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1, filename + " should contain exactly one inline script");
  assert.doesNotThrow(() => new Script(scripts[0][1], { filename }));
  assert.doesNotMatch(html, /<script\s+src=/i, filename + " must not load JavaScript dependencies");
}

test("activity dashboard has one self-contained inline JavaScript program that parses", () => {
  assertInlineScriptParses(dashboard, "docs/index.html");
});

test("activity dashboard exposes live GitHub activity streams and the separate manual", () => {
  for (const id of ["commits-list", "prs-list", "issues-list", "releases-list", "activity-feed"]) {
    assert.ok(dashboard.includes('id="' + id + '"'), "missing dashboard region: " + id);
  }
  assert.match(dashboard, /api\.github\.com\/search\/commits/);
  assert.match(dashboard, /api\.github\.com\/search\/issues/);
  assert.match(dashboard, /api\.github\.com\/users\/michaelkage\/repos/);
  assert.match(dashboard, /how-it-works\.html/);
  assert.match(dashboard, /AbortSignal\.timeout/);
});

test("how-it-works manual has one self-contained inline JavaScript program that parses", () => {
  assertInlineScriptParses(manual, "docs/how-it-works.html");
});

test("manual exposes the actual repository API endpoints and embeds cleanly", () => {
  assert.match(manual, /window\.self\s*!==\s*window\.top/);
  assert.match(manual, /apiBase\+"\/releases\/latest"/);
  assert.match(manual, /getJSON\(apiBase\)/);
  assert.match(manual, /commits\?per_page=1/);
  assert.match(manual, /is-embedded/);
});

test("simulation models the real archive path, issue fields, activity markers and JSON schema", () => {
  assert.match(manual, /logs\/"\+year\+"\/"\+month\+"\/"\+input\.date\+"\.md/);
  for (const field of ["Shipped", "Learned", "Blockers", "Tomorrow"]) {
    assert.ok(manual.includes('"' + field + '"'), "missing issue field: " + field);
  }
  assert.match(manual, /ACTIVITY:START/);
  assert.match(manual, /schema_version:1/);
  assert.match(manual, /no false empty-activity result is written/i);
});
