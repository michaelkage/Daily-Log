const REPOSITORY_PATTERN = /^[^/]+\\/[^/]+$/;

export function parseRepositoryList(value = "") {
  return [...new Set(String(value).split(/[\\s,]+/).map((item) => item.trim()).filter(Boolean))];
}

export async function discoverRepositories(api, currentRepository, configuredRepositories = [], discoverAccount = false) {
  const discovered = [];
  if (discoverAccount) {
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({
        visibility: "all",
        affiliation: "owner,collaborator,organization_member",
        per_page: "100",
        page: String(page),
      });
      const batch = await api("/user/repos?" + params);
      if (!Array.isArray(batch)) throw new Error("GitHub repository discovery returned an invalid response.");
      discovered.push(...batch.map((item) => item.full_name).filter(Boolean));
      if (batch.length < 100) break;
    }
  }

  const repositories = [...new Set([...discovered.filter((item) => item !== currentRepository), ...configuredRepositories])];
  const invalid = repositories.filter((item) => !REPOSITORY_PATTERN.test(item));
  if (invalid.length) throw new Error("Invalid repository setting(s): " + invalid.join(", "));
  return repositories;
}

export async function collectRepositoryActivity(api, fullName, since, until) {
  const [owner, name] = fullName.split("/");
  const base = "/repos/" + owner + "/" + name;
  const sinceIso = since.toISOString();
  const untilIso = until.toISOString();
  const inWindow = (value) => Boolean(value && value >= sinceIso && value <= untilIso);

  const [repository, commits, pulls, issues, releases] = await Promise.all([
    api(base),
    api(base + "/commits?" + new URLSearchParams({ since: sinceIso, until: untilIso, per_page: "100" })),
    api(base + "/pulls?state=all&sort=updated&direction=desc&per_page=100"),
    api(base + "/issues?" + new URLSearchParams({ state: "all", since: sinceIso, sort: "updated", direction: "desc", per_page: "100" })),
    api(base + "/releases?per_page=100"),
  ]);
  if (!Array.isArray(commits) || !Array.isArray(pulls) || !Array.isArray(issues) || !Array.isArray(releases)) {
    throw new Error("One or more activity endpoints returned an invalid response.");
  }

  const recentCommits = commits.filter((item) =>
    inWindow(item.commit?.author?.date) || inWindow(item.commit?.committer?.date)
  ).map((item) => ({
    sha: String(item.sha ?? "").slice(0, 7),
    message: String(item.commit?.message ?? "").split("\\n")[0].replaceAll("\\r", ""),
    author: item.commit?.author?.name ?? item.author?.login ?? "Unknown",
    date: item.commit?.author?.date ?? item.commit?.committer?.date ?? "",
    url: item.html_url ?? "https://github.com/" + fullName + "/commit/" + item.sha,
  }));

  const recentPulls = pulls.filter((item) => inWindow(item.updated_at)).map((item) => ({
    number: item.number,
    title: item.title,
    state: item.merged_at && inWindow(item.merged_at) ? "merged" : item.state,
    action: item.merged_at && inWindow(item.merged_at) ? "Merged" : "Updated",
    url: item.html_url,
    updatedAt: item.updated_at,
  }));

  const recentIssues = issues.filter((item) => !item.pull_request && inWindow(item.updated_at)).map((item) => ({
    number: item.number,
    title: item.title,
    state: item.state,
    action: inWindow(item.closed_at) ? "Closed" : inWindow(item.created_at) ? "Opened" : "Updated",
    url: item.html_url,
    updatedAt: item.updated_at,
  }));

  const recentReleases = releases.filter((item) => inWindow(item.published_at)).map((item) => ({
    title: item.name || item.tag_name,
    url: item.html_url,
    publishedAt: item.published_at,
  }));

  if (!recentCommits.length && !recentPulls.length && !recentIssues.length && !recentReleases.length) return null;

  return {
    fullName,
    repository: {
      description: repository.description ?? "",
      language: repository.language ?? "",
      defaultBranch: repository.default_branch ?? "",
      url: repository.html_url ?? "https://github.com/" + fullName,
    },
    commits: recentCommits,
    pulls: recentPulls,
    issues: recentIssues,
    releases: recentReleases,
  };
}

export function renderActivityBlock(results, failures = []) {
  const start = "<!-- ACTIVITY:START -->";
  const end = "<!-- ACTIVITY:END -->";
  let activity;
  if (results.length) {
    activity = results.map((result) => {
      const meta = [result.repository.language, result.repository.defaultBranch ? "default branch: " + result.repository.defaultBranch : ""].filter(Boolean);
      const description = result.repository.description ? "\\n_" + escapeMarkdown(result.repository.description) + "_" : "";
      const commits = result.commits.map((item) =>
        "- Commit [" + item.sha + "](" + item.url + ") — " + escapeMarkdown(item.message) +
        " _(by " + escapeMarkdown(item.author) + (item.date ? ", " + item.date.replace("T", " ").replace("Z", " UTC") : "") + ")_"
      );
      const pulls = result.pulls.map((item) =>
        "- " + item.action + " PR [#" + item.number + " " + escapeMarkdown(item.title) + "](" + item.url + ")"
      );
      const issues = result.issues.map((item) =>
        "- " + item.action + " issue [#" + item.number + " " + escapeMarkdown(item.title) + "](" + item.url + ")"
      );
      const releases = result.releases.map((item) =>
        "- Published release [" + escapeMarkdown(item.title) + "](" + item.url + ")"
      );
      return "### [" + escapeMarkdown(result.fullName) + "](" + result.repository.url + ")" +
        (meta.length ? " · " + escapeMarkdown(meta.join(" · ")) : "") + description +
        "\\n" + [...commits, ...pulls, ...issues, ...releases].join("\\n");
    }).join("\\n\\n");
  } else {
    activity = "_No GitHub activity was recorded in the collection window._";
  }
  if (failures.length) {
    activity += "\\n\\n> ⚠️ Could not scan: " +
      failures.map((item) => escapeMarkdown(item.repository) + " (" + escapeMarkdown(item.reason) + ")").join("; ");
  }
  return start + "\\n## Shipped Today (GitHub activity)\\n" + activity + "\\n" + end;
}

function escapeMarkdown(value) {
  return String(value)
    .replaceAll("\\\\", "\\\\\\\\")
    .replaceAll("[", "\\\\[")
    .replaceAll("]", "\\\\]")
    .replaceAll("(", "\\\\(")
    .replaceAll(")", "\\\\)")
    .replaceAll("|", "\\\\|");
}
