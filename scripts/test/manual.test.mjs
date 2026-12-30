import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const dashboard = readFileSync(new URL("../../docs/index.html", import.meta.url), "utf8");
const dashboardScript = readFileSync(new URL("../../docs/assets/dashboard.js", import.meta.url), "utf8");
const dashboardStyles = readFileSync(new URL("../../docs/assets/dashboard.css", import.meta.url), "utf8");
const manual = readFileSync(new URL("../../docs/how-it-works.html", import.meta.url), "utf8");
const dashboardGenerator = readFileSync(new URL("../generate-dashboard.mjs", import.meta.url), "utf8");
const githubClient = readFileSync(new URL("../lib/github.mjs", import.meta.url), "utf8");
const activityCollector = readFileSync(new URL("../collect-activity.mjs", import.meta.url), "utf8");
const monthlyGenerator = readFileSync(new URL("../monthly-summary.mjs", import.meta.url), "utf8");

function assertScriptParses(source, filename) {
  assert.doesNotThrow(() => new Script(source, { filename }));
}

test("activity dashboard loads modular first-party assets", () => {
  assert.match(dashboard, /assets\/dashboard\.js/);
  assert.match(dashboard, /assets\/dashboard\.css/);
  assert.doesNotMatch(dashboard, /<script>\s*[\s\S]*?<\/script>/i);
  assertScriptParses(dashboardScript, "docs/assets/dashboard.js");
  assert.ok(dashboardStyles.includes(".filters"));
  assert.ok(dashboardStyles.includes(":focus-visible"));
  assert.ok(dashboardStyles.includes("prefers-color-scheme:dark"));
  assert.ok(dashboardStyles.includes("prefers-reduced-motion:reduce"));
});

test("activity dashboard exposes curated project activity and accessible discovery controls", () => {
  for (const id of ["recent-activity", "project-highlights", "activity-timeline", "activity-search", "activity-type", "activity-repository", "load-more", "timeline-count"]) {
    assert.ok(dashboard.includes('id="' + id + '"'), "missing dashboard region: " + id);
  }
  assert.match(dashboardScript, /\.\/data\/dashboard\.json/);
  assert.match(dashboardScript, /renderTimeline/);
  assert.match(dashboardScript, /AbortSignal\.timeout/);
  assert.doesNotMatch(dashboardScript, /api\.github\.com/);
});

test("repository explorer and analytics pages use generated datasets", () => {
  const repositories = readFileSync(new URL("../../docs/repositories.html", import.meta.url), "utf8");
  const repository = readFileSync(new URL("../../docs/repository.html", import.meta.url), "utf8");
  const analytics = readFileSync(new URL("../../docs/analytics.html", import.meta.url), "utf8");
  assert.match(repositories, /data\/repositories-index\.json/);
  assert.match(repository, /data\/repositories-index\.json/);
  assert.match(repository, /fetch\(entry\.path/);
  assert.match(repository, /Project activity pulse/);
  assert.match(repository, /pulse-direction/);
  assert.match(repository, /pulse-weeks/);
  assert.match(repository, /pulse-coverage/);
  assert.match(repository, /two recent two-week windows/);
  assert.match(repository, /not measures of project quality/);
  assert.match(repository, /Work items &amp; milestones/);
  assert.match(repository, /work-item-summary/);
  assert.match(repository, /const grouped=new Map\(\)/);
  assert.match(repository, /kind==="pull_request"\|\|kind==="issue"/);
  assert.match(repository, /recorded updates distilled into/);
  const repositoryScript = repository.split("<script>")[1]?.split("</script>")[0];
  assert.ok(repositoryScript, "repository page should contain its inline application script");
  assertScriptParses(repositoryScript, "docs/repository.html");
  assert.match(dashboardGenerator, /data\/repository-profiles\//);
  assert.match(dashboardGenerator, /putFiles\(repositoryFiles/);
  assert.match(dashboardGenerator, /repositoryFiles\.push\([\s\S]*?repositories-index\.json/);
  assert.match(dashboardGenerator, /eventsForRepository\.map\(\(\{ type, occurred_at, title, actor, url, activity_classification \}\)/);
  assert.match(analytics, /data\/analytics\.json/);
  assert.match(analytics, /portfolio-readout/);
  assert.match(analytics, /activity signal quality/i);
  assert.match(analytics, /meaningfulLifecycle/);
  assert.match(repository, /repo-signal-quality/);
  assert.match(dashboardGenerator, /meaningful_trends/);
  assert.match(analytics, /Top-three concentration/);
  assert.match(analytics, /project-heatmap/);
  assert.match(analytics, /completeWeeks/);
  assert.match(analytics, /current partial week is excluded/);
  assert.match(analytics, /comparison coverage is incomplete/);
});

test("how-it-works manual has one self-contained inline JavaScript program that parses", () => {
  const scripts = [...manual.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1);
  assertScriptParses(scripts[0][1], "docs/how-it-works.html");
});

test("dashboard displays verified GitHub activity actors", () => {
  assert.ok(dashboardScript.includes('const actorLabel=event=>event.actor?" · by "+event.actor:"";'));
  assert.ok(dashboardScript.includes("esc(actorLabel(event))"));
  assert.match(activityCollector, /paginateRecent: activityPaginateRecent/);
});

test("manual exposes the repository API endpoints and embeds cleanly", () => {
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

test("dashboard generator writes real Markdown and valid JSON file endings", () => {
  assert.match(dashboardGenerator, /next steps\.\n\nAutomated activity capture/);
  assert.match(dashboardGenerator, /JSON\.stringify\(payload, null, 2\) \+ "\\n"/);
  assert.doesNotMatch(dashboardGenerator, /next steps\\\\n\\\\nAutomated activity capture/);
  assert.doesNotMatch(dashboardGenerator, /JSON\.stringify\(payload, null, 2\) \+ "\\\\n"/);
});

test("GitHub API ETag caching stores and reuses the response body safely", () => {
  assert.match(githubClient, /const responseCache = new Map\(\)/);
  assert.match(githubClient, /responseCache\.get\(url\)/);
  assert.match(githubClient, /responseCache\.set\(url, \{ etag, data \}\)/);
  assert.match(githubClient, /response\.status === 304[\s\S]*?cachedResponse\.data/);
  assert.match(githubClient, /data\.encoding === "none"[\s\S]*?git\/blobs/);
  assert.match(githubClient, /decodeGitHubContent\(contentData\)/);
  assert.doesNotMatch(githubClient, /\betags\.(?:get|set)\(|\bcached\.data/);
  assert.match(githubClient, /currentSha = latest\?\.sha/);
  assert.match(githubClient, /attempt < 4/);
  assert.match(githubClient, /GitHub API 422/);
});

test("scheduled activity collector wires the authenticated API and respects concurrency limits", () => {
  assert.match(activityCollector, /Object\.assign\(\(path, options\) => activityApi\(path, options\), \{ paginate: activityPaginate, paginateRecent: activityPaginateRecent \}\)/);
  assert.match(activityCollector, /Math\.min\(config\.github\.maxConcurrentRepositories, repositories\.length\)/);
  assert.match(activityCollector, /await Promise\.all\(Array\.from\(/);
  assert.match(activityCollector, /const api = Object\.assign/);
  assert.match(activityCollector, /discoverRepositories\(api,/);
});

test("dashboard analytics use a rolling Lagos calendar window and deduplicate events", () => {
  assert.match(dashboardGenerator, /windowStartDate\.setUTCDate\(windowStartDate\.getUTCDate\(\) - \(config\.dashboard\.recentEntries - 1\)\)/);
  assert.match(dashboardGenerator, /const windowDates = \[\]/);
  assert.match(dashboardGenerator, /summarizeSnapshotQuality\(windowDates, validSnapshots/);
  assert.match(dashboardGenerator, /eventDateFormatter = new Intl\.DateTimeFormat\("en-CA", \{[\s\S]*?timeZone: config\.timezone/);
  assert.match(dashboardGenerator, /new Map\(events\.map\(\(event\) => \[event\.id, event\]\)\)/);
  assert.match(dashboardGenerator, /window: \{ days: config\.dashboard\.recentEntries, from: windowStart, to: windowEnd, timezone: config\.timezone \}/);
});

test("monthly review metrics deduplicate events and rank repositories by unique activity", () => {
  assert.match(monthlyGenerator, /const eventsById = new Map\(\)/);
  assert.match(monthlyGenerator, /eventsById\.set\(event\.id, event\)/);
  assert.match(monthlyGenerator, /repositoryCounts = Object\.entries\(events\.reduce/);
  assert.match(monthlyGenerator, /unique structured events/);
});
