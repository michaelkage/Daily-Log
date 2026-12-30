import test from "node:test";
import assert from "node:assert/strict";
import { classifyActivityEvent, summarizeActivitySignals } from "../lib/classification.mjs";

test("separates meaningful development from maintenance and generated changes", () => {
  assert.equal(classifyActivityEvent({type:"commit",title:"feat(auth): add passkeys",actor:"michael"}).signal,"meaningful");
  assert.equal(classifyActivityEvent({type:"commit",title:"chore(log): update daily journal",actor:"michael"}).category,"maintenance");
  assert.equal(classifyActivityEvent({type:"commit",title:"Update package-lock.json",actor:"michael"}).category,"generated");
});
test("identifies automation and keeps issue administration as context", () => {
  assert.equal(classifyActivityEvent({type:"commit",title:"refresh data",actor:"github-actions[bot]"}).category,"automation");
  assert.equal(classifyActivityEvent({type:"issue",title:"Bug report",actor:"michael",metadata:{action:"Labeled"}}).signal,"context");
});
test("summarizes signals without dropping events", () => {
  const events=[
    {type:"commit",title:"feat: add search",actor:"michael"},
    {type:"commit",title:"chore: bump dependencies",actor:"michael"},
    {type:"commit",title:"update",actor:"github-actions[bot]"},
  ];
  const summary=summarizeActivitySignals(events);
  assert.equal(summary.total,3);
  assert.equal(summary.meaningful,1);
  assert.equal(summary.supporting,1);
  assert.equal(summary.noise,1);
  assert.equal(summary.meaningful_share_percent,33);
});
