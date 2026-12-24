import test from "node:test";
import assert from "node:assert/strict";
import {
  collectRepositoryActivity,
  discoverRepositories,
  parseRepositoryList,
  renderActivityBlock,
} from "../lib/activity.mjs";

const since = new Date("2026-12-16T00:00:00.000Z");
const until = new Date("2026-12-17T00:00:00.000Z");

test("parses configured repositories without duplicates", () => {
  assert.deepEqual(parseRepositoryList("a/one, b/two\na/one"), ["a/one", "b/two"]);
});

test("account discovery paginates and includes the journal repository", async () => {
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (new URL("https://example.test" + path).searchParams.get("page") === "1") {
      return Array.from({ length: 100 }, (_, i) => ({ full_name: "owner/repo-" + i }));
    }
    return [{ full_name: "owner/last" }];
  };
  const repos = await discoverRepositories(api, "owner/daily-log", ["owner/extra"], true);
  assert.equal(calls.length, 2);
  assert.equal(repos.length, 103);
  assert.ok(repos.includes("owner/daily-log"));
  assert.ok(repos.includes("owner/last"));
  assert.ok(repos.includes("owner/extra"));
});

test("captures PR, issue and release activity even when there are no commits", async () => {
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (path === "/repos/acme/project") return {
      description: "A project", language: "JavaScript", default_branch: "main",
      html_url: "https://github.com/acme/project",
    };
    if (path.includes("/commits?")) return [];
    if (path.includes("/issues/events")) return [
      { id: 7001, event: "merged", created_at: "2026-12-16T12:00:00.000Z", actor: { login: "reviewer" }, issue: { number: 7, title: "Ship feature", html_url: "https://github.com/acme/project/pull/7", pull_request: { merged_at: "2026-12-16T12:00:00.000Z" } } },
      { id: 7002, event: "closed", created_at: "2026-12-16T12:00:01.000Z", actor: { login: "reviewer" }, issue: { number: 7, title: "Ship feature", html_url: "https://github.com/acme/project/pull/7", pull_request: { merged_at: "2026-12-16T12:00:00.000Z" } } },
      { id: 9001, event: "opened", created_at: "2026-12-16T13:00:00.000Z", actor: { login: "reporter" }, issue: { number: 9, title: "Track regression", html_url: "https://github.com/acme/project/issues/9" } },
    ];
    if (path.includes("/releases")) return [{
      name: "v1.2.0", tag_name: "v1.2.0", published_at: "2026-12-16T14:00:00.000Z",
      html_url: "https://github.com/acme/project/releases/tag/v1.2.0",
    }];
    throw new Error("Unexpected API path: " + path);
  };

  const result = await collectRepositoryActivity(api, "acme/project", since, until);
  assert.equal(result.commits.length, 0);
  assert.equal(result.pulls.length, 1);
  assert.equal(result.pulls[0].action, "Merged");
  assert.equal(result.pulls[0].actor, "reviewer");
  assert.equal(result.pulls[0].eventId, "7001");
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].action, "Opened");
  assert.equal(result.issues[0].actor, "reporter");
  assert.equal(result.issues[0].eventId, "9001");
  assert.equal(result.releases.length, 1);
  assert.equal(result.releases[0].tagName, "v1.2.0");
  assert.equal(result.releases[0].publishedAt, "2026-12-16T14:00:00.000Z");
  assert.equal(result.releases[0].author, null);
  assert.ok(calls.some((path) => path.includes("/issues/events")));
});

test("collects every page from activity endpoints when pagination is available", async () => {
  const calls = [];
  const api = async (path) => {
    if (path === "/repos/acme/busy") return { html_url: "https://github.com/acme/busy" };
    throw new Error("Array endpoint bypassed pagination: " + path);
  };
  api.paginate = async (path) => {
    calls.push(path);
    if (path.includes("/commits?")) return [
      { sha: "page-one", commit: { message: "First page", author: { date: "2026-12-16T10:00:00.000Z", name: "Dev" } }, html_url: "https://github.com/acme/busy/commit/page-one" },
      { sha: "page-two", commit: { message: "Second page", author: { date: "2026-12-16T11:00:00.000Z", name: "Dev" } }, html_url: "https://github.com/acme/busy/commit/page-two" },
    ];
    if (path.includes("/pulls?")) return [];
    if (path.includes("/issues/events")) return [];
  api.paginateRecent = async (path, cutoff) => {
    calls.push(path);
    assert.equal(cutoff, since.toISOString());
    assert.ok(path.endsWith("/issues/events"));
    return [];
  };
    if (path.endsWith("/releases")) return [];
    throw new Error("Unexpected paginated path: " + path);
  };

  const result = await collectRepositoryActivity(api, "acme/busy", since, until);
  assert.equal(result.commits.length, 2);
  assert.deepEqual(result.commits.map(item => item.sha), ["page-one", "page-two"]);
  assert.equal(calls.length, 3);
  assert.ok(calls.some(path => path.includes("/commits?")));
  assert.ok(calls.some(path => path.includes("/issues/events")));
  assert.ok(calls.some(path => path.endsWith("/releases")));
});

test("uses the committer timestamp consistently for commit activity windows and dates", async () => {
  const api = async (path) => {
    if (path === "/repos/acme/timestamps") return { html_url: "https://github.com/acme/timestamps" };
    if (path.includes("/commits?")) return [
      {
        sha: "committed-in-window",
        commit: {
          message: "Rebased change",
          author: { name: "Dev", date: "2026-12-10T10:00:00.000Z" },
          committer: { name: "Dev", date: "2026-12-16T10:00:00.000Z" },
        },
      },
      {
        sha: "authored-in-window-only",
        commit: {
          message: "Old commit",
          author: { name: "Dev", date: "2026-12-16T11:00:00.000Z" },
          committer: { name: "Dev", date: "2026-12-15T23:59:59.000Z" },
        },
      },
    ];
    if (path.includes("/pulls?")) return [];
    if (path.includes("/issues/events")) return [];
    if (path.includes("/releases")) return [];
    throw new Error("Unexpected API path: " + path);
  };
  const result = await collectRepositoryActivity(api, "acme/timestamps", since, until);
  assert.equal(result.commits.length, 1);
  assert.equal(result.commits[0].sha, "committed-in-window");
  assert.equal(result.commits[0].date, "2026-12-16T10:00:00.000Z");
});

test("ignores GitHub Actions bot activity instead of treating automation commits as engineering work", async () => {
  const api = async (path) => {
    if (path === "/repos/acme/automated") return { html_url: "https://github.com/acme/automated" };
    if (path.includes("/commits?")) return [{
      sha: "automation-commit",
      author: { login: "github-actions[bot]" },
      commit: { message: "chore(log): create daily entry", author: { name: "github-actions[bot]", date: "2026-12-16T10:00:00.000Z" } },
    }];
    if (path.includes("/pulls?")) return [];
    if (path.includes("/issues/events")) return [{ id: 99, event: "opened", created_at: "2026-12-16T10:00:00.000Z", actor: { login: "github-actions[bot]" }, issue: { number: 3, title: "Automated", html_url: "https://github.com/acme/automated/issues/3" } }];
    if (path.includes("/releases")) return [];
    throw new Error("Unexpected API path: " + path);
  };
  assert.equal(await collectRepositoryActivity(api, "acme/automated", since, until), null);
});

test("ignores activity outside the requested time window", async () => {
  const api = async (path) => {
    if (path === "/repos/acme/quiet") return { html_url: "https://github.com/acme/quiet" };
    if (path.includes("/commits?")) return [];
    if (path.includes("/pulls?")) return [];
    if (path.includes("/issues/events")) return [];
    if (path.includes("/releases")) return [{
      name: "old", published_at: "2026-12-15T23:59:59.000Z",
      html_url: "https://github.com/acme/quiet/releases/tag/old",
    }];
    throw new Error("Unexpected API path: " + path);
  };
  assert.equal(await collectRepositoryActivity(api, "acme/quiet", since, until), null);
});

test("renders all activity types and partial scan failures", () => {
  const markdown = renderActivityBlock([{
    fullName: "acme/project",
    repository: { language: "JavaScript", defaultBranch: "main", description: "", url: "https://github.com/acme/project" },
    commits: [{ sha: "abc1234", message: "Fix parser", author: "Dev", date: "2026-12-16T10:00:00Z", url: "https://github.com/acme/project/commit/abc1234" }],
    pulls: [{ number: 7, title: "Ship it", action: "Merged", url: "https://github.com/acme/project/pull/7" }],
    issues: [{ number: 9, title: "Regression", action: "Opened", url: "https://github.com/acme/project/issues/9" }],
    releases: [{ title: "v1.2.0", url: "https://github.com/acme/project/releases/tag/v1.2.0" }],
  }], [{ repository: "acme/private", reason: "Forbidden" }]);

  for (const expected of ["Commit", "Merged PR", "Opened issue", "Published release", "acme/private"]) {
    assert.ok(markdown.includes(expected), "missing " + expected);
  }
  assert.match(markdown, /<!-- ACTIVITY:START -->[\s\S]*<!-- ACTIVITY:END -->/);
});
