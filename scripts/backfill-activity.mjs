import { activityApi, activityPaginate, activityPaginateRecent, getFile, getTree, putFile } from "./lib/github.mjs";
import { getConfig } from "./lib/config.mjs";
import { getNigeriaDate, getZonedDayWindowForDate } from "./lib/date.mjs";
import { collectRepositoryActivity, discoverRepositories, parseRepositoryList, renderActivityBlock } from "./lib/activity.mjs";
import { normalizeActivity, preserveFailedRepositoryEvents } from "./lib/schema.mjs";

const config = getConfig();
const repository = process.env.GITHUB_REPOSITORY;
const repositoryParts = repository?.split("/") ?? [];
if (repositoryParts.length !== 2 || repositoryParts.some((part) => !part)) {
  throw new Error("GITHUB_REPOSITORY must be in owner/repository format.");
}
const days = Number(process.env.BACKFILL_DAYS ?? 90);
if (!Number.isInteger(days) || days < 1 || days > 365) {
  throw new Error("BACKFILL_DAYS must be an integer between 1 and 365.");
}

const api = Object.assign((path) => activityApi(path), { paginate: activityPaginate, paginateRecent: activityPaginateRecent });
const repositories = await discoverRepositories(
  api,
  repository,
  parseRepositoryList([...config.repositories, process.env.GH_ACTIVITY_REPOS ?? ""]),
  Boolean(process.env.GH_ACTIVITY_TOKEN),
);
if (!repositories.length) throw new Error("No repositories are configured for historical backfill.");

const today = getNigeriaDate();
const cursor = new Date(today + "T00:00:00.000Z");
const dates = [];
for (let offset = days - 1; offset >= 0; offset -= 1) {
  const target = new Date(cursor);
  target.setUTCDate(target.getUTCDate() - offset);
  dates.push(target.toISOString().slice(0, 10));
}
const firstWindow = getZonedDayWindowForDate(dates[0], config.timezone);
const lastWindow = getZonedDayWindowForDate(dates.at(-1), config.timezone);
const rangeSince = firstWindow.since;
const rangeUntil = lastWindow.until;
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: config.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const resultsByDate = new Map(dates.map((date) => [date, []]));
const failures = [];
let nextRepository = 0;

function localDate(value) {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? dateFormatter.format(new Date(timestamp)) : null;
}

async function worker() {
  while (nextRepository < repositories.length) {
    const name = repositories[nextRepository++];
    try {
      const result = await collectRepositoryActivity(api, name, rangeSince, rangeUntil);
      if (!result) continue;
      for (const date of dates) {
        const dayResult = {
          ...result,
          commits: result.commits.filter((item) => localDate(item.date) === date),
          pulls: result.pulls.filter((item) => localDate(item.createdAt) === date),
          issues: result.issues.filter((item) => localDate(item.createdAt) === date),
          releases: result.releases.filter((item) => localDate(item.publishedAt) === date),
        };
        if (dayResult.commits.length || dayResult.pulls.length || dayResult.issues.length || dayResult.releases.length) {
          resultsByDate.get(date).push(dayResult);
        }
      }
    } catch (error) {
      failures.push({ repository: name, reason: String(error?.message ?? error).slice(0, 240) });
    }
  }
}

await Promise.all(Array.from(
  { length: Math.min(config.github.maxConcurrentRepositories, repositories.length) },
  worker,
));
if (failures.length === repositories.length) {
  throw new Error("Backfill failed for every repository in the requested range; existing snapshots were preserved.");
}

const tree = await getTree();
if (tree.truncated) throw new Error("Git tree response was truncated; refusing to calculate archive day numbers.");
const isDigits = (value, length) => typeof value === "string" && value.length === length &&
  [...value].every((character) => character >= "0" && character <= "9");
const archiveCount = (tree.tree ?? []).filter((item) => {
  const parts = item.path.split("/");
  const filename = parts[3] ?? "";
  const date = filename.endsWith(".md") ? filename.slice(0, -3) : "";
  return parts.length === 4 && parts[0] === "logs" &&
    isDigits(parts[1], 4) && isDigits(parts[2], 2) &&
    date.length === 10 && date[4] === "-" && date[7] === "-" &&
    isDigits(date.slice(0, 4), 4) && isDigits(date.slice(5, 7), 2) && isDigits(date.slice(8, 10), 2);
}).length;
let archiveDayNumber = archiveCount + 1;
const template = await getFile("template.md");
if (!template) throw new Error("template.md is missing.");

let written = 0;
for (const date of dates) {
  const window = getZonedDayWindowForDate(date, config.timezone);
  const results = resultsByDate.get(date);
  const snapshot = normalizeActivity(results, { owner: config.account.owner, window });
  snapshot.collection = {
    repositories_scanned: repositories.length,
    repositories_with_activity: results.length,
    failures,
  };
  const dataPath = config.journal.structuredDataPath
    .replace("{year}", date.slice(0, 4))
    .replace("{month}", date.slice(5, 7))
    .replace("{date}", date);
  const existingSnapshot = await getFile(dataPath);
  preserveFailedRepositoryEvents(snapshot, existingSnapshot?.content, failures);
  await putFile(dataPath, JSON.stringify(snapshot, null, 2) + "\n", "data(backfill): snapshot " + date, existingSnapshot?.sha);

  const archivePath = config.journal.archivePath
    .replace("{year}", date.slice(0, 4))
    .replace("{month}", date.slice(5, 7))
    .replace("{date}", date);
  const existingEntry = await getFile(archivePath);
  if (existingEntry || results.length > 0) {
    let content = existingEntry?.content;
    if (!existingEntry) {
      content = template.content
        .replaceAll("{{DATE}}", date)
        .replaceAll("{{DAY_NUMBER}}", String(archiveDayNumber++))
        .replaceAll("{{GITHUB_ACTIVITY}}", "_Activity was collected from GitHub history._");
    }
    const block = renderActivityBlock(results, failures);
    const startMarker = "<!-- ACTIVITY:START -->";
    const endMarker = "<!-- ACTIVITY:END -->";
    const start = content.indexOf(startMarker);
    const end = content.indexOf(endMarker, start);
    content = start >= 0 && end >= 0
      ? content.slice(0, start) + block + content.slice(end + endMarker.length)
      : content.trimEnd() + "\n\n" + block + "\n";
    await putFile(archivePath, content, "chore(backfill): archive activity for " + date, existingEntry?.sha);
  }

  written += snapshot.total_events;
  console.log(date + ": " + snapshot.total_events + " events across " + results.length + " active repositories.");
}
console.log("Backfill complete: " + days + " Lagos calendar days, " + written + " events across " + repositories.length + " repositories.");
