import { activityApi, activityPaginate, getFile, putFile } from "./lib/github.mjs";
import { getConfig } from "./lib/config.mjs";
import { normalizeActivity, preserveFailedRepositoryEvents } from "./lib/schema.mjs";
import { getNigeriaDayWindow } from "./lib/date.mjs";
import { collectRepositoryActivity, discoverRepositories, parseRepositoryList, renderActivityBlock } from "./lib/activity.mjs";

const config = getConfig();
const api = Object.assign((path, options) => activityApi(path, options), { paginate: activityPaginate });
const repository = process.env.GITHUB_REPOSITORY;
if (!repository || !/^[^/]+\/[^/]+$/.test(repository)) {
  throw new Error("GITHUB_REPOSITORY must be in owner/repository format.");
}

const configured = parseRepositoryList([...config.repositories, process.env.GH_ACTIVITY_REPOS ?? ""]);
const hasAccountToken = Boolean(process.env.GH_ACTIVITY_TOKEN);
if (!hasAccountToken && configured.length === 0) {
  console.warn(
    "GH_ACTIVITY_TOKEN is not configured. Only the Daily-Log repository can be scanned. " +
    "Add a read-only token as the GH_ACTIVITY_TOKEN Actions secret to discover your account repositories automatically."
  );
}

const repositories = await discoverRepositories(api, repository, configured, hasAccountToken);
const { date, since, until } = getNigeriaDayWindow();
const [year, month] = date.split("-");
const path = "logs/" + year + "/" + month + "/" + date + ".md";
const entry = await getFile(path);
if (!entry) throw new Error("Daily entry does not exist: " + path);

const results = [];
const failures = [];
let nextRepository = 0;
async function collectWorker() {
  while (nextRepository < repositories.length) {
    const fullName = repositories[nextRepository++];
    try {
      const result = await collectRepositoryActivity(api, fullName, since, until);
      if (result) results.push(result);
      else console.log("Skipping " + fullName + ": no matching activity in the last 24 hours.");
    } catch (error) {
      const reason = String(error?.message ?? error).split("\n")[0].slice(0, 240);
      failures.push({ repository: fullName, reason });
      console.warn("Activity unavailable for " + fullName + ": " + reason);
    }
  }
}
await Promise.all(Array.from(
  { length: Math.min(config.github.maxConcurrentRepositories, repositories.length) },
  () => collectWorker(),
));

if (results.length === 0 && failures.length === repositories.length) {
  throw new Error(
    "Activity collection failed for every discovered repository; preserving the existing activity block. " +
    failures.map((item) => item.repository + ": " + item.reason).join("; ")
  );
}

const block = renderActivityBlock(results, failures);
const structured = normalizeActivity(results, {
  owner: config.account.owner,
  window: { since, until, timezone: config.timezone },
});
structured.collection = { repositories_scanned: repositories.length, repositories_with_activity: results.length, failures };
const dataPath = config.journal.structuredDataPath
  .replace("{year}", date.slice(0, 4)).replace("{month}", date.slice(5, 7)).replace("{date}", date);
const existingData = await getFile(dataPath);
preserveFailedRepositoryEvents(structured, existingData?.content, failures);
await putFile(dataPath, JSON.stringify(structured, null, 2) + "\n", "chore(data): snapshot activity for " + date, existingData?.sha);
const pattern = /<!-- ACTIVITY:START -->[\s\S]*?<!-- ACTIVITY:END -->/;
let content = entry.content;
if (pattern.test(content)) content = content.replace(pattern, block);
else content = content.trimEnd() + "\n\n" + block + "\n";

await putFile(path, content, "chore(log): enrich " + date + " with repository activity", entry.sha);
console.log(
  "Recorded " + structured.total_events + " normalized events across " + results.length + " active repositories; skipped " +
  (repositories.length - results.length - failures.length) + " with no matching activity; " +
  failures.length + " scan failure(s)."
);
