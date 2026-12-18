export const ACTIVITY_SCHEMA_VERSION = 1;
const TYPES = new Set(["commit", "pull_request", "issue", "release"]);

export function normalizeActivity(results, { owner, generatedAt = new Date().toISOString(), window }) {
  if (!Array.isArray(results)) throw new TypeError("Activity results must be an array.");
  const events = [];
  for (const result of results) {
    const repository = result.fullName;
    for (const item of result.commits ?? []) events.push(record("commit", repository, item.sha, item.message, item.date, item.author, item.url, { sha: item.sha }));
    for (const item of result.pulls ?? []) events.push(record("pull_request", repository, String(item.number) + ":" + String(item.updatedAt ?? ""), item.title, item.updatedAt, item.actor, item.url, { number: item.number, action: item.action }));
    for (const item of result.issues ?? []) events.push(record("issue", repository, String(item.number) + ":" + String(item.updatedAt ?? ""), item.title, item.updatedAt, item.actor, item.url, { number: item.number, action: item.action }));
    for (const item of result.releases ?? []) events.push(record("release", repository, String(item.tagName ?? item.title) + ":" + String(item.publishedAt ?? ""), item.title, item.publishedAt, item.author, item.url, { tag_name: item.tagName }));
  }
  const unique = new Map();
  for (const event of events) {
    if (!TYPES.has(event.type) || !event.id || !event.occurred_at) continue;
    unique.set(event.id, event);
  }
  return {
    schema_version: ACTIVITY_SCHEMA_VERSION,
    generated_at: generatedAt,
    owner,
    window: { since: window.since.toISOString(), until: window.until.toISOString(), timezone: window.timezone },
    total_events: unique.size,
    events: [...unique.values()].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)),
  };
}
function record(type, repository, sourceId, title, occurredAt, actor, url, metadata) {
  const id = repository + ":" + type + ":" + String(sourceId ?? "");
  return {
    id, type, repository, owner: repository.split("/")[0],
    title: String(title ?? "").trim().slice(0, 500),
    occurred_at: occurredAt ?? null,
    actor: actor ? String(actor) : null,
    url: url ?? null,
    metadata,
  };
}

/**
 * Retain the last known events for repositories that failed during a partial sync.
 * Successful repositories are replaced by the current snapshot; failed ones are carried forward.
 */
export function preserveFailedRepositoryEvents(snapshot, previousContent, failures = []) {
  const failedRepositories = new Set(failures.map((failure) => failure.repository).filter(Boolean));
  if (!failedRepositories.size || typeof previousContent !== "string") return snapshot;

  let previous;
  try {
    previous = JSON.parse(previousContent);
  } catch {
    return snapshot;
  }
  if (previous?.schema_version !== ACTIVITY_SCHEMA_VERSION || !Array.isArray(previous.events)) return snapshot;

  const events = new Map((snapshot.events ?? []).filter((event) => event?.id).map((event) => [event.id, event]));
  for (const event of previous.events) {
    if (event?.id && failedRepositories.has(event.repository) && !events.has(event.id)) {
      events.set(event.id, event);
    }
  }
  snapshot.events = [...events.values()].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  snapshot.total_events = snapshot.events.length;
  return snapshot;
}
