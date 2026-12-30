import { getFile, getTree, putFile, putFiles } from "./lib/github.mjs";
import { getNigeriaDate } from "./lib/date.mjs";
import { getConfig } from "./lib/config.mjs";
import { validateActivitySnapshot } from "./lib/validate.mjs";
import { summarizeSnapshotQuality } from "./lib/quality.mjs";
import { aggregateActivity, buildHistoricalTrends } from "./lib/analytics.mjs";
import { classifyActivityEvent, summarizeActivitySignals } from "./lib/classification.mjs";

const config = getConfig();
const tree = await getTree();
if (tree.truncated) throw new Error("Git tree response was truncated; refusing to publish an incomplete dashboard.");
const entries = (tree.tree ?? [])
  .map((item) => {
    const match = item.path.match(/^logs\/(\d{4})\/(\d{2})\/(\d{4}-\d{2}-\d{2})\.md$/);
    return match ? { path: item.path, date: match[3] } : null;
  })
  .filter(Boolean)
  .sort((a, b) => b.date.localeCompare(a.date));
const dates = [...new Set(entries.map((item) => item.date))];
const total = dates.length;
const dateSet = new Set(dates);
let streak = 0;
const cursor = new Date(getNigeriaDate() + "T00:00:00.000Z");
if (!dateSet.has(cursor.toISOString().slice(0, 10))) cursor.setUTCDate(cursor.getUTCDate() - 1);
while (dateSet.has(cursor.toISOString().slice(0, 10))) {
  streak += 1;
  cursor.setUTCDate(cursor.getUTCDate() - 1);
}

const recent = await Promise.all(entries.slice(0, 10).map(async (entry) => {
  const file = await getFile(entry.path);
  if (!file) return null;
  const highlight = extractHighlight(file.content);
  const tags = [...file.content.matchAll(/(?:^|\s)#([a-zA-Z0-9_-]+)/g)].map((match) => match[1]).slice(0, 4);
  const label = highlight || extractActivitySummary(file.content) || "Daily engineering log";
  return { date: entry.date, path: entry.path, highlight: label, tags };
}));
const rows = recent.filter(Boolean);
const latest = rows[0] ?? null;
const dashboard = `<!-- START -->
## 📊 Engineering Dashboard

![Total logs](https://img.shields.io/badge/logs-${total}-2563eb?style=flat-square)
![Current streak](https://img.shields.io/badge/current%20streak-${streak}%20days-16a34a?style=flat-square)

Public engineering journal — experiments, shipped work, lessons, and next steps.

Automated activity capture runs daily at 23:55 Africa/Lagos, grouping events by the Nigeria calendar day.

### Recent entries

| Date (Africa/Lagos) | Highlight | Tags |
|---|---|---|
${rows.length ? rows.map((item) => `| [${item.date}](${item.path}) | ${escapeCell(item.highlight)} | ${item.tags.length ? item.tags.map((tag) => `\`#${tag}\``).join(" ") : "—"} |`).join("\n") : "| No entries yet | Your first log will appear here | — |"}

### Archive

Browse the complete history in [logs/](logs/) and weekly reviews in [weekly/](weekly/). Monthly engineering reviews are archived in [monthly/](monthly/). Historical snapshots can be regenerated with the [backfill workflow](../../actions/workflows/backfill.yml).

### Portfolio integration

Fetch [latest.json](latest.json) for the latest highlight, entry URL, total log count, and current streak. This file is generated alongside the dashboard for portfolio integrations.

### Capture a day

[Open a Daily Log issue](../../issues/new?template=daily-log.yml) to record your progress without editing Markdown by hand.

### Application architecture

The automation publishes versioned activity snapshots under data/activity/ and static dashboard datasets under docs/data/. Commits and releases use their source timestamps; pull request and issue activity uses GitHub event IDs, event timestamps, and the actual event actor rather than the item's opener or last-updated timestamp. Repeated source events are deduplicated across overlapping snapshots. The website reads these generated files rather than making fan-out requests to the unauthenticated GitHub API. The public pages include [Activity](https://michaelkage.github.io/Daily-Log/), [Repositories](https://michaelkage.github.io/Daily-Log/repositories.html), and [Analytics](https://michaelkage.github.io/Daily-Log/analytics.html).

Core settings live in [daily-log.config.json](daily-log.config.json). Africa/Lagos is the authoritative journal timezone.

### Configuration

Set the repository variable \`GH_ACTIVITY_REPOS\` to a comma- or newline-separated list of \`owner/repository\` names to include activity from other repositories. For private or cross-repository access, add a \`GH_ACTIVITY_TOKEN\` Actions secret with read access to those repositories. Without it, activity collection uses the workflow's repository-scoped token.

<!-- END -->

## About

This repository documents daily engineering progress and lessons learned, building in public one commit at a time.

_Repository established February 3, 2026. The original launch notes remain in the repository history._
`;
const readme = await getFile("README.md");
if (!readme) throw new Error("README.md is missing.");
await putFile("README.md", dashboard, "docs: refresh engineering dashboard", readme.sha);
const latestPayload = {
  schema_version: 1,
  generated_at: new Date().toISOString(),
  total_logs: total,
  current_streak: streak,
  latest_entry: latest ? {
    date: latest.date,
    path: latest.path,
    highlight: latest.highlight,
    tags: latest.tags,
    url: `https://github.com/${process.env.GITHUB_REPOSITORY}/blob/main/${latest.path}`,
  } : null,
};
const latestFile = await getFile("latest.json");
await putFile("latest.json", `${JSON.stringify(latestPayload, null, 2)}\n`, "docs: publish machine-readable latest log", latestFile?.sha);
const latestMarkdown = latest ? await getFile(latest.path) : null;
const activityMatch = latestMarkdown?.content.match(/<!-- ACTIVITY:START -->[\s\S]*?<!-- ACTIVITY:END -->/);
const activityPayload = {
  schema_version: 1,
  generated_at: new Date().toISOString(),
  date: latest?.date ?? null,
  source_url: latest ? `https://github.com/${process.env.GITHUB_REPOSITORY}/blob/main/${latest.path}` : null,
  markdown: activityMatch?.[0] ?? null,
};
const activityFile = await getFile("docs/activity.json");
await putFile("docs/activity.json", `${JSON.stringify(activityPayload, null, 2)}\n`, "docs: publish live activity feed", activityFile?.sha);

const windowEnd = getNigeriaDate();
const windowStartDate = new Date(windowEnd + "T00:00:00.000Z");
windowStartDate.setUTCDate(windowStartDate.getUTCDate() - (config.dashboard.recentEntries - 1));
const windowStart = windowStartDate.toISOString().slice(0, 10);
const windowDates = [];
for (const cursor = new Date(windowStart + "T00:00:00.000Z"); cursor <= new Date(windowEnd + "T00:00:00.000Z"); cursor.setUTCDate(cursor.getUTCDate() + 1)) {
  windowDates.push(cursor.toISOString().slice(0, 10));
}
const snapshots = await Promise.all(windowDates.map(async (date) => {
  const [year, month] = date.split("-");
  const snapshotPath = "data/activity/" + year + "/" + month + "/" + date + ".json";
  const snapshot = await getFile(snapshotPath);
  if (!snapshot) return null;
  try {
    const payload = JSON.parse(snapshot.content);
    const validation = validateActivitySnapshot(payload);
    if (!validation.valid) {
      console.warn("Skipping invalid activity snapshot: " + snapshotPath + " — " + validation.errors.join("; "));
      return null;
    }
    return { ...payload, date };
  } catch {
    console.warn("Skipping invalid activity snapshot: " + snapshotPath);
    return null;
  }
}));
const validSnapshots = snapshots.filter(Boolean);
const dataQuality = summarizeSnapshotQuality(windowDates, validSnapshots, { now: new Date(), freshnessThresholdHours: config.dashboard.freshnessThresholdHours });
const eventDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit",
});
const events = validSnapshots.flatMap((snapshot) => snapshot.events)
  .filter((event) => {
    if (!event || typeof event.id !== "string" || typeof event.occurred_at !== "string") return false;
    const timestamp = Date.parse(event.occurred_at);
    if (!Number.isFinite(timestamp)) return false;
    const localDate = eventDateFormatter.format(new Date(timestamp));
    return localDate >= windowStart && localDate <= windowEnd;
  })
  .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
const uniqueEvents = [...new Map(events.map((event) => [event.id, event])).values()]
  .map((event) => ({ ...event, activity_classification: classifyActivityEvent(event) }));
const activitySignals = summarizeActivitySignals(uniqueEvents);
const meaningfulEvents = uniqueEvents.filter((event) => event.activity_classification.signal === "meaningful");
const aggregates = aggregateActivity(uniqueEvents, config.timezone);
const historicalTrends = buildHistoricalTrends(uniqueEvents, config.timezone, { from: windowStart, to: windowEnd });
const meaningfulTrends = buildHistoricalTrends(meaningfulEvents, config.timezone, { from: windowStart, to: windowEnd });
if (historicalTrends.portfolio_focus?.available) {
  const comparison = historicalTrends.portfolio_focus.comparison;
  const inComparedRange = (date) => date >= comparison.previous.start && date <= comparison.current.end;
  const missingDates = (dataQuality.missing_dates ?? []).filter(inComparedRange);
  const partialDates = (dataQuality.partial_dates ?? []).filter(inComparedRange);
  historicalTrends.portfolio_focus.coverage = {
    complete: missingDates.length === 0 && partialDates.length === 0,
    missing_dates: missingDates,
    partial_dates: partialDates,
  };
}
if (historicalTrends.project_lifecycle?.available) {
  const lifecycle = historicalTrends.project_lifecycle;
  const missingDates = (dataQuality.missing_dates ?? []).filter(date => date >= lifecycle.comparison.start && date <= lifecycle.comparison.end);
  const partialDates = (dataQuality.partial_dates ?? []).filter(date => date >= lifecycle.comparison.start && date <= lifecycle.comparison.end);
  lifecycle.coverage = {
    complete: missingDates.length === 0 && partialDates.length === 0,
    missing_dates: missingDates,
    partial_dates: partialDates,
  };
}
const { by_type: byType, by_repository: byRepository } = aggregates;
const dashboardPayload = {
  schema_version: 1,
  generated_at: new Date().toISOString(),
  owner: process.env.GITHUB_REPOSITORY?.split("/")[0] ?? "michaelkage",
  window: { days: config.dashboard.recentEntries, from: windowStart, to: windowEnd, timezone: config.timezone },
  counts: { total: uniqueEvents.length, ...byType },
  activity_signals: activitySignals,
  meaningful_event_count: meaningfulEvents.length,
  by_repository: byRepository,
  events: uniqueEvents.slice(0, 500),
  data_quality: dataQuality,
};
const analyticsPayload = {
  schema_version: 1,
  generated_at: dashboardPayload.generated_at,
  window_days: config.dashboard.recentEntries,
  timezone: config.timezone,
  window: { from: windowStart, to: windowEnd },
  data_quality: dataQuality,
  activity_signals: activitySignals,
  ...aggregates,
  historical_trends: historicalTrends,
  meaningful_trends: meaningfulTrends,
};
for (const [path, payload, message] of [
  ["docs/data/dashboard.json", dashboardPayload, "docs: publish precomputed activity dashboard data"],
  ["docs/data/analytics.json", analyticsPayload, "docs: publish engineering analytics data"],
]) {
  const current = await getFile(path);
  await putFile(path, JSON.stringify(payload, null, 2) + "\n", message, current?.sha);
}

const repositoryFiles = byRepository.map((item) => {
  const repository = item.repository;
  const filename = repository.replace("/", "--") + ".json";
  const eventsForRepository = uniqueEvents.filter((event) => event.repository === repository);
  const lifecycle = historicalTrends.project_lifecycle?.profiles?.find((profile) => profile.repository === repository) ?? null;
  const weekly = historicalTrends.repository_weekly?.find((profile) => profile.repository === repository)?.periods ?? [];
  const monthly = historicalTrends.repository_monthly?.find((profile) => profile.repository === repository)?.periods ?? [];
  const payload = {
    schema_version: 1,
    generated_at: dashboardPayload.generated_at,
    window: dashboardPayload.window,
    data_quality: dataQuality,
    repository: {
      repository,
      total_events: item.count,
      events: eventsForRepository.map(({ type, occurred_at, title, actor, url, activity_classification }) => ({ type, occurred_at, title, actor, url, activity_classification })),
    },
    trend: lifecycle,
    weekly,
    monthly,
  };
  return { path: "docs/data/repository-profiles/" + filename, content: JSON.stringify(payload) + "\n" };
});
const repositoryIndexPayload = {
  schema_version: 1,
  generated_at: dashboardPayload.generated_at,
  repositories: Object.fromEntries(byRepository.map((item) => [item.repository, {
    path: "./data/repository-profiles/" + item.repository.replace("/", "--") + ".json",
    total_events: item.count,
  }])),
};
repositoryFiles.push({
  path: "docs/data/repositories-index.json",
  content: JSON.stringify(repositoryIndexPayload) + "\n",
});
await putFiles(repositoryFiles, "docs: publish repository profiles and index atomically");

console.log(`Dashboard updated: ${total} logs, ${streak}-day current streak.`);

function extractHighlight(markdown) {
  const headings = ["Shipped", "What I Built", "Highlight"];
  for (const heading of headings) {
    const pattern = new RegExp("^###? [^\\n]*" + heading + "[^\\n]*\\n+([\\s\\S]*?)(?=^###? |^---|$)", "im");
    const match = markdown.match(pattern);
    if (match) {
      const line = match[1].split("\n").map((item) => item.replace(/^\s*[-*]\s*/, "").trim()).find((item) => item && !item.startsWith("<!--"));
      if (line) return line.replace(/^_+|_+$/g, "").slice(0, 180);
    }
  }
  return "";
}
// Keep README highlights useful even when the manual Shipped field is blank.
function extractActivitySummary(markdown) {
  const match = markdown.match(/<!-- ACTIVITY:START -->([\s\S]*?)<!-- ACTIVITY:END -->/);
  if (!match) return "";
  const body = match[1];
  if (/No GitHub activity|No repositories had commits|No matching activity/i.test(body)) return "No GitHub activity recorded";
  const repositories = [...body.matchAll(/^### \[([^\]]+)\]/gm)].length;
  const events = [...body.matchAll(/^\s*- (?:Commit|[^\n]+ PR \[#|[^\n]+ issue \[#|Published release)/gm)].length;
  return repositories ? repositories + " repositories active · " + events + " events" : "";
}
function escapeCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}
