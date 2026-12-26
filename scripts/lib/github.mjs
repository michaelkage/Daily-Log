import { setTimeout as delay } from "node:timers/promises";
import { getConfig } from "./config.mjs";
import { decodeGitHubContent } from "./content.mjs";

const config = getConfig();
const token = process.env.GITHUB_TOKEN;
const activityToken = process.env.GH_ACTIVITY_TOKEN || token;
const repository = process.env.GITHUB_REPOSITORY;

if (!token || !repository) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
const [owner, repo] = repository.split("/");
if (!owner || !repo) throw new Error("Invalid GITHUB_REPOSITORY: " + repository);

const responseCache = new Map();
const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = config.github.requestTimeoutMs;

export async function api(path, options = {}, accessToken = token) {
  const url = path.startsWith("https://") ? path : "https://api.github.com" + path;
  let attempt = 0;
  while (true) {
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + accessToken,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    };
    const cachedResponse = options.method ? null : responseCache.get(url);
    if (cachedResponse?.etag && !headers["If-None-Match"]) headers["If-None-Match"] = cachedResponse.etag;
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers,
        signal: options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (attempt++ >= MAX_ATTEMPTS - 1) throw new Error("GitHub network request failed for " + path + ": " + error.message);
      await delay(backoff(attempt));
      continue;
    }
    if (response.status === 304) {
      if (!cachedResponse) throw new Error("GitHub returned 304 without a cached response for " + path);
      return cachedResponse.data;
    }
    if (response.ok) {
      if (response.status === 204) return null;
      const data = await response.json();
      const etag = response.headers.get("etag");
      if (etag && !options.method) responseCache.set(url, { etag, data });
      return data;
    }
    const remaining = response.headers.get("x-ratelimit-remaining");
    const reset = Number(response.headers.get("x-ratelimit-reset"));
    const retryAfter = Number(response.headers.get("retry-after"));
    const retryable = response.status === 429 || response.status >= 500 ||
      (response.status === 403 && (remaining === "0" || retryAfter > 0));
    const detail = (await response.text()).slice(0, 1200);
    if (!retryable || attempt++ >= MAX_ATTEMPTS - 1) {
      throw new Error("GitHub API " + response.status + " " + path + ": " + detail);
    }
    const wait = retryAfter > 0 ? retryAfter * 1000 :
      response.status === 403 && remaining === "0" && reset > 0
        ? Math.max(1000, reset * 1000 - Date.now())
        : backoff(attempt);
    await delay(Math.min(wait, 120000));
  }
}

function backoff(attempt) {
  return Math.min(1000 * 2 ** Math.max(0, attempt - 1), 30000) + Math.floor(Math.random() * 250);
}

export async function paginate(path, accessToken = token, maxPages = config.github.maxPagesPerEndpoint) {
  const output = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const separator = path.includes("?") ? "&" : "?";
    const batch = await api(path + separator + "per_page=100&page=" + page, {}, accessToken);
    if (!Array.isArray(batch)) throw new Error("Expected a paginated array response from " + path);
    output.push(...batch);
    if (batch.length < 100) return output;
  }
  throw new Error("Pagination safety limit exceeded for " + path + "; refusing to publish incomplete data.");
}

export async function activityApi(path, options = {}) {
  return api(path, options, activityToken);
}
export async function activityPaginate(path) {
  return paginate(path, activityToken);
}
export async function activityPaginateRecent(path, sinceIso) {
  if (!Number.isFinite(Date.parse(sinceIso))) throw new TypeError("A valid event cutoff timestamp is required.");
  const output = [];
  for (let page = 1; page <= config.github.maxPagesPerEndpoint; page += 1) {
    const separator = path.includes("?") ? "&" : "?";
    const batch = await api(path + separator + "per_page=100&page=" + page, {}, activityToken);
    if (!Array.isArray(batch)) throw new Error("Expected a paginated array response from " + path);
    output.push(...batch.filter((event) => event?.created_at && event.created_at >= sinceIso));
    if (batch.length < 100 || batch.every((event) => !event?.created_at || event.created_at < sinceIso)) return output;
  }
  throw new Error("Recent-event pagination safety limit exceeded for " + path + "; refusing to publish incomplete data.");
}

export async function getFile(path) {
  try {
    const data = await api("/repos/" + owner + "/" + repo + "/contents/" + encodePath(path));
    if (!data) return null;
    const contentData = data.encoding === "none" || typeof data.content !== "string"
      ? await api("/repos/" + owner + "/" + repo + "/git/blobs/" + data.sha)
      : data;
    return { content: decodeGitHubContent(contentData), sha: data.sha };
  } catch (error) {
    if (String(error.message).includes("GitHub API 404")) return null;
    throw error;
  }
}
export async function putFile(path, content, message, sha) {
  let currentSha = sha;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const body = { message, content: Buffer.from(content, "utf8").toString("base64") };
    if (currentSha) body.sha = currentSha;
    try {
      return await api("/repos/" + owner + "/" + repo + "/contents/" + encodePath(path), {
        method: "PUT", body: JSON.stringify(body),
      });
    } catch (error) {
      if (!String(error.message).includes("GitHub API 409") || attempt === 2) throw error;
      const latest = await getFile(path);
      currentSha = latest?.sha;
    }
  }
  throw new Error("Could not publish " + path + " after resolving concurrent updates.");
}

// Publish a related set of generated files as one atomic Git commit.
export async function putFiles(files, message) {
  if (!Array.isArray(files) || files.length === 0) return null;
  const repository = await api("/repos/" + owner + "/" + repo);
  const branch = repository.default_branch;
  const blobs = [];
  for (let offset = 0; offset < files.length; offset += 8) {
    const batch = files.slice(offset, offset + 8);
    const created = await Promise.all(batch.map(async (file) => {
      if (!file.path || file.path.startsWith("/") || file.path.split("/").includes("..")) {
        throw new Error("Refusing to publish an unsafe generated path.");
      }
      const blob = await api("/repos/" + owner + "/" + repo + "/git/blobs", {
        method: "POST",
        body: JSON.stringify({ content: file.content, encoding: "utf-8" }),
      });
      return { path: file.path, mode: "100644", type: "blob", sha: blob.sha };
    }));
    blobs.push(...created);
  }
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const ref = await api("/repos/" + owner + "/" + repo + "/git/ref/heads/" + encodeURIComponent(branch));
    const parent = await api("/repos/" + owner + "/" + repo + "/git/commits/" + ref.object.sha);
    const tree = await api("/repos/" + owner + "/" + repo + "/git/trees", {
      method: "POST",
      body: JSON.stringify({ base_tree: parent.tree.sha, tree: blobs }),
    });
    const commit = await api("/repos/" + owner + "/" + repo + "/git/commits", {
      method: "POST",
      body: JSON.stringify({ message, tree: tree.sha, parents: [parent.sha] }),
    });
    try {
      await api("/repos/" + owner + "/" + repo + "/git/refs/heads/" + encodeURIComponent(branch), {
        method: "PATCH",
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
      return commit.sha;
    } catch (error) {
      const conflict = String(error.message).includes("GitHub API 422") ||
        String(error.message).includes("GitHub API 409");
      if (!conflict || attempt === 3) throw error;
      await delay(150 * (attempt + 1));
    }
  }
  throw new Error("Could not publish generated repository profiles after concurrent updates.");
}
export async function deleteFile(path, sha, message) {
  return api("/repos/" + owner + "/" + repo + "/contents/" + encodePath(path), {
    method: "DELETE", body: JSON.stringify({ message, sha }),
  });
}
export async function getTree() {
  const repositoryData = await api("/repos/" + owner + "/" + repo);
  return api("/repos/" + owner + "/" + repo + "/git/trees/" + repositoryData.default_branch + "?recursive=1");
}
export async function getIssue(number) {
  return api("/repos/" + owner + "/" + repo + "/issues/" + number);
}
export const repoOwner = owner;
export const repoName = repo;
function encodePath(path) { return path.split("/").map(encodeURIComponent).join("/"); }
