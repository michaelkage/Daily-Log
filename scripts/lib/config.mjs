import { readFileSync } from "node:fs";

let cached;
export function getConfig() {
  if (cached) return cached;
  const defaults = {
    schema_version: 1,
    repositories: [],
    account: { owner: process.env.GITHUB_REPOSITORY?.split("/")[0] || "michaelkage" },
    timezone: "Africa/Lagos",
    github: { requestTimeoutMs: 20000, maxConcurrentRepositories: 4, maxPagesPerEndpoint: 100 },
    collection: { includeOwnedRepositories: true, includeCollaborations: true, activityTypes: ["commit", "pull_request", "issue", "release"] },
    journal: { archivePath: "logs/{year}/{month}/{date}.md", structuredDataPath: "data/activity/{year}/{month}/{date}.json" },
    dashboard: { publicDataPath: "docs/data", recentEntries: 30, freshnessThresholdHours: 36 },
  };
  let file = {};
  try { file = JSON.parse(readFileSync(new URL("../../daily-log.config.json", import.meta.url), "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw new Error("daily-log.config.json is invalid: " + error.message); }
  cached = {
    ...defaults, ...file,
    repositories: Array.isArray(file.repositories) ? file.repositories : defaults.repositories,
    account: { ...defaults.account, ...file.account },
    github: { ...defaults.github, ...file.github },
    collection: { ...defaults.collection, ...file.collection },
    journal: { ...defaults.journal, ...file.journal },
    dashboard: { ...defaults.dashboard, ...file.dashboard },
  };
  if (!Array.isArray(cached.repositories) || cached.repositories.some((item) => typeof item !== "string" || !/^[^/]+\/[^/]+$/.test(item))) throw new Error("repositories must contain owner/repository strings.");
  if (!Number.isInteger(cached.dashboard.freshnessThresholdHours) || cached.dashboard.freshnessThresholdHours < 1) throw new Error("dashboard.freshnessThresholdHours must be positive.");
  if (!Number.isInteger(cached.github.requestTimeoutMs) || cached.github.requestTimeoutMs < 1000) throw new Error("github.requestTimeoutMs must be at least 1000.");
  if (!Number.isInteger(cached.github.maxConcurrentRepositories) || cached.github.maxConcurrentRepositories < 1) throw new Error("github.maxConcurrentRepositories must be positive.");
  if (!Number.isInteger(cached.github.maxPagesPerEndpoint) || cached.github.maxPagesPerEndpoint < 1) throw new Error("github.maxPagesPerEndpoint must be positive.");
  new Intl.DateTimeFormat("en", { timeZone: cached.timezone });
  return cached;
}
