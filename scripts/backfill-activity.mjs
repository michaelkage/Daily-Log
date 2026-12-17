import { activityApi, activityPaginate, getFile, putFile } from "./lib/github.mjs";
import { getConfig } from "./lib/config.mjs";
import { getNigeriaDate, getZonedDayWindowForDate } from "./lib/date.mjs";
import { collectRepositoryActivity, discoverRepositories, parseRepositoryList } from "./lib/activity.mjs";
import { normalizeActivity, preserveFailedRepositoryEvents } from "./lib/schema.mjs";

const config = getConfig();
const repository = process.env.GITHUB_REPOSITORY;
if (!repository || !/^[^/]+\/[^/]+$/.test(repository)) throw new Error("GITHUB_REPOSITORY must be in owner/repository format.");
const days = Number(process.env.BACKFILL_DAYS ?? 30);
if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("BACKFILL_DAYS must be an integer between 1 and 365.");
const api = Object.assign((path) => activityApi(path), { paginate: activityPaginate });
const repositories = await discoverRepositories(api, repository, parseRepositoryList([...config.repositories, process.env.GH_ACTIVITY_REPOS ?? ""]), Boolean(process.env.GH_ACTIVITY_TOKEN));
if (!repositories.length) throw new Error("No repositories are configured for historical backfill.");
const today = getNigeriaDate();
const [year, month, day] = today.split("-").map(Number);
const cursor = new Date(Date.UTC(year, month - 1, day));
let written = 0;
for (let offset = days - 1; offset >= 0; offset -= 1) {
  const target = new Date(cursor);
  target.setUTCDate(target.getUTCDate() - offset);
  const date = target.toISOString().slice(0, 10);
  const window = getZonedDayWindowForDate(date, config.timezone);
  const results = [];
  const failures = [];
  let index = 0;
  async function worker() {
    while (index < repositories.length) {
      const name = repositories[index++];
      try {
        const result = await collectRepositoryActivity(api, name, window.since, window.until);
        if (result) results.push(result);
      } catch (error) {
        failures.push({ repository: name, reason: String(error?.message ?? error).slice(0, 240) });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(config.github.maxConcurrentRepositories, repositories.length) }, worker));
  if (!results.length && failures.length === repositories.length) {
    throw new Error("Backfill failed for every repository on " + date + "; existing snapshots were preserved.");
  }
  const snapshot = normalizeActivity(results, { owner: config.account.owner, window });
  snapshot.collection = { repositories_scanned: repositories.length, repositories_with_activity: results.length, failures };
  const path = config.journal.structuredDataPath.replace("{year}", date.slice(0, 4)).replace("{month}", date.slice(5, 7)).replace("{date}", date);
  const existing = await getFile(path);
  preserveFailedRepositoryEvents(snapshot, existing?.content, failures);
  await putFile(path, JSON.stringify(snapshot, null, 2) + "\n", "data(backfill): snapshot " + date, existing?.sha);
  written += snapshot.total_events;
  console.log(date + ": " + snapshot.total_events + " events across " + results.length + " active repositories.");
}
console.log("Backfill complete: " + days + " Lagos calendar days, " + written + " events.");
