const BOT_SUFFIX = /(?:\\[bot\\]|bot)$/i;
const AUTOMATION = /(?:github actions|dependabot|renovate|all-contributors|semantic-release)/i;
const GENERATED = /(?:generated (?:file|code|docs)|lockfile|package-lock|pnpm-lock|yarn\\.lock|cargo\\.lock|poetry\\.lock|uv\\.lock|vendor\\/|dist\\/|build\\/|coverage\\/|\\.min\\.(?:js|css))/i;
const MAINTENANCE = /^(?:chore|ci|build|deps?|refactor|style|test|docs|perf|revert)(?:\\([^)]*\\))?:/i;
const ADMIN = /^(?:assign|label|milestone|review requested|review request removed|unassigned|unlabeled|renamed|locked|unlocked)/i;

/**
 * Classifies an event without deleting it from the historical record.
 * Classification is deliberately conservative: unknown events remain visible.
 */
export function classifyActivityEvent(event) {
  const title = String(event?.title ?? "").trim();
  const actor = String(event?.actor ?? "");
  const type = String(event?.type ?? "");
  const metadata = event?.metadata ?? {};
  const action = String(metadata.action ?? "");
  const lower = title.toLowerCase();

  if (BOT_SUFFIX.test(actor) || AUTOMATION.test(actor) || /\\[bot\\]/i.test(title)) {
    return { category: "automation", signal: "noise", confidence: "high", reason: "bot_actor" };
  }
  if (type === "commit" && (GENERATED.test(title) || MAINTENANCE.test(title))) {
    const generated = GENERATED.test(title);
    return { category: generated ? "generated" : "maintenance", signal: "supporting", confidence: "medium", reason: generated ? "generated_artifact" : "maintenance_commit" };
  }
  if (type === "commit") {
    if (/^(?:feat|fix|hotfix|security)(?:\\([^)]*\\))?:/i.test(title) || /\\b(?:implement|add|introduce|ship|support|resolve|repair|secure)\\b/i.test(title)) {
      return { category: "development", signal: "meaningful", confidence: "high", reason: "feature_or_fix" };
    }
    return { category: "development", signal: "meaningful", confidence: "medium", reason: "human_commit" };
  }
  if (type === "release") return { category: "development", signal: "meaningful", confidence: "high", reason: "published_release" };
  if (type === "pull_request") {
    if (/merged/i.test(action) || /merged/i.test(title)) return { category: "development", signal: "meaningful", confidence: "high", reason: "merged_pull_request" };
    if (/opened|ready for review/i.test(action)) return { category: "development", signal: "supporting", confidence: "medium", reason: "proposed_change" };
    return { category: "administrative", signal: "supporting", confidence: "medium", reason: "pull_request_lifecycle" };
  }
  if (type === "issue") {
    if (ADMIN.test(action)) return { category: "administrative", signal: "context", confidence: "medium", reason: "issue_housekeeping" };
    return { category: "planning", signal: "context", confidence: "low", reason: "issue_tracking" };
  }
  if (AUTOMATION.test(lower)) return { category: "automation", signal: "noise", confidence: "low", reason: "automation_keyword" };
  return { category: "unclassified", signal: "context", confidence: "low", reason: "insufficient_context" };
}

export function summarizeActivitySignals(events) {
  const summary = {
    total: 0,
    meaningful: 0,
    supporting: 0,
    context: 0,
    noise: 0,
    by_category: { development: 0, maintenance: 0, generated: 0, automation: 0, administrative: 0, planning: 0, unclassified: 0 },
  };
  for (const event of events ?? []) {
    const classification = event.activity_classification ?? classifyActivityEvent(event);
    summary.total += 1;
    summary[classification.signal] = (summary[classification.signal] ?? 0) + 1;
    summary.by_category[classification.category] = (summary.by_category[classification.category] ?? 0) + 1;
  }
  summary.meaningful_share_percent = summary.total ? Math.round(summary.meaningful / summary.total * 100) : 0;
  return summary;
}
