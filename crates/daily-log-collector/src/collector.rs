use crate::{CollectionBatch, CollectorError, RepositoryActivity, RepositoryMetadata};
use chrono::{DateTime, SecondsFormat, Utc};
use daily_log_core::{ActivityEvent, ActivityType, CollectionFailure, CollectionStatus};
use daily_log_github::GitHubClient;
use futures_util::{stream, StreamExt};
use serde_json::{json, Value};

/// Collect one repository's commits, pull requests, issues, and releases.
pub async fn collect_repository_activity(
    client: &GitHubClient,
    full_name: &str,
    since: DateTime<Utc>,
    until: DateTime<Utc>,
) -> Result<RepositoryActivity, CollectorError> {
    let mut segments = full_name.split('/');
    let owner = segments.next().unwrap_or_default();
    let name = segments.next().unwrap_or_default();
    if owner.is_empty() || name.is_empty() || segments.next().is_some() {
        return Err(CollectorError::InvalidRepository(full_name.to_owned()));
    }
    if since > until {
        return Err(CollectorError::InvalidWindow);
    }

    let base = format!("repos/{owner}/{name}");
    let since_query = since.to_rfc3339_opts(SecondsFormat::Secs, true);
    let until_query = until.to_rfc3339_opts(SecondsFormat::Secs, true);
    let commits_endpoint =
        format!("{base}/commits?since={since_query}&until={until_query}&per_page=100");
    let pulls_endpoint = format!("{base}/pulls?state=all&sort=updated&direction=desc&per_page=100");
    let issues_endpoint = format!(
        "{base}/issues?state=all&since={since_query}&sort=updated&direction=desc&per_page=100"
    );
    let releases_endpoint = format!("{base}/releases?per_page=100");
    let metadata_endpoint = base.clone();

    let (repository, commits, pulls, issues, releases) = tokio::try_join!(
        client.get_json::<Value>(&metadata_endpoint),
        client.get_paginated::<Value>(&commits_endpoint),
        client.get_paginated::<Value>(&pulls_endpoint),
        client.get_paginated::<Value>(&issues_endpoint),
        client.get_paginated::<Value>(&releases_endpoint),
    )?;

    let metadata = RepositoryMetadata {
        full_name: full_name.to_owned(),
        description: string_field(&repository, "description"),
        language: string_field(&repository, "language"),
        default_branch: string_field(&repository, "default_branch").unwrap_or_default(),
        url: string_field(&repository, "html_url")
            .unwrap_or_else(|| format!("https://github.com/{full_name}")),
    };

    let mut events =
        Vec::with_capacity(commits.len() + pulls.len() + issues.len() + releases.len());

    for commit in commits {
        let author_date = nested_string(&commit, &["commit", "author", "date"]);
        let committer_date = nested_string(&commit, &["commit", "committer", "date"]);
        let occurred_at = in_window(author_date.as_deref(), since, until)
            .or_else(|| in_window(committer_date.as_deref(), since, until));
        let Some(occurred_at) = occurred_at else {
            continue;
        };

        let sha = string_field(&commit, "sha").unwrap_or_default();
        if sha.is_empty() {
            continue;
        }
        let message = nested_string(&commit, &["commit", "message"])
            .unwrap_or_default()
            .lines()
            .next()
            .unwrap_or_default()
            .to_owned();
        let actor = nested_string(&commit, &["author", "login"])
            .or_else(|| nested_string(&commit, &["commit", "author", "name"]));
        let url = string_field(&commit, "html_url")
            .or_else(|| Some(format!("https://github.com/{full_name}/commit/{sha}")));

        events.push(event(
            full_name,
            owner,
            format!("{full_name}:commit:{sha}"),
            EventPayload {
                kind: ActivityType::Commit,
                title: message,
                occurred_at,
                actor,
                url,
                metadata: json!({"sha": sha}),
            },
        ));
    }

    for pull in pulls {
        let Some(occurred_at) =
            in_window(string_field(&pull, "updated_at").as_deref(), since, until)
        else {
            continue;
        };
        let Some(number) = number_field(&pull, "number") else {
            continue;
        };
        let title = string_field(&pull, "title").unwrap_or_default();
        let action =
            if in_window(string_field(&pull, "merged_at").as_deref(), since, until).is_some() {
                "Merged"
            } else if string_field(&pull, "state").as_deref() == Some("closed") {
                "Closed"
            } else {
                "Updated"
            };
        events.push(event(
            full_name,
            owner,
            format!(
                "{full_name}:pull_request:{number}:{}",
                occurred_at.to_rfc3339()
            ),
            EventPayload {
                kind: ActivityType::PullRequest,
                title,
                occurred_at,
                actor: nested_string(&pull, &["user", "login"]),
                url: string_field(&pull, "html_url"),
                metadata: json!({"number": number, "action": action, "state": string_field(&pull, "state")}),
            },
        ));
    }

    for issue in issues {
        if issue.get("pull_request").is_some() {
            continue;
        }
        let Some(occurred_at) =
            in_window(string_field(&issue, "updated_at").as_deref(), since, until)
        else {
            continue;
        };
        let Some(number) = number_field(&issue, "number") else {
            continue;
        };
        let title = string_field(&issue, "title").unwrap_or_default();
        let action = if in_window(string_field(&issue, "closed_at").as_deref(), since, until)
            .is_some()
        {
            "Closed"
        } else if in_window(string_field(&issue, "created_at").as_deref(), since, until).is_some() {
            "Opened"
        } else if string_field(&issue, "state").as_deref() == Some("closed") {
            "Closed/updated"
        } else {
            "Updated"
        };
        events.push(event(
            full_name,
            owner,
            format!("{full_name}:issue:{number}:{}", occurred_at.to_rfc3339()),
            EventPayload {
                kind: ActivityType::Issue,
                title,
                occurred_at,
                actor: nested_string(&issue, &["user", "login"]),
                url: string_field(&issue, "html_url"),
                metadata: json!({"number": number, "action": action, "state": string_field(&issue, "state")}),
            },
        ));
    }

    for release in releases {
        let Some(occurred_at) = in_window(
            string_field(&release, "published_at").as_deref(),
            since,
            until,
        ) else {
            continue;
        };
        let tag = string_field(&release, "tag_name").unwrap_or_default();
        if tag.is_empty() {
            continue;
        }
        let title = string_field(&release, "name")
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| tag.clone());
        events.push(event(
            full_name,
            owner,
            format!("{full_name}:release:{tag}:{}", occurred_at.to_rfc3339()),
            EventPayload {
                kind: ActivityType::Release,
                title,
                occurred_at,
                actor: nested_string(&release, &["author", "login"]),
                url: string_field(&release, "html_url"),
                metadata: json!({"tag_name": tag, "draft": release.get("draft").and_then(Value::as_bool).unwrap_or(false)}),
            },
        ));
    }

    events.sort_unstable_by(|left, right| {
        left.occurred_at
            .cmp(&right.occurred_at)
            .then_with(|| left.id.cmp(&right.id))
    });

    Ok(RepositoryActivity {
        repository: metadata,
        events,
    })
}

/// Collect repositories concurrently while preserving per-repository failures.
pub async fn collect_repositories<I, S>(
    client: &GitHubClient,
    repositories: I,
    since: DateTime<Utc>,
    until: DateTime<Utc>,
    concurrency: usize,
) -> CollectionBatch
where
    I: IntoIterator<Item = S>,
    S: Into<String>,
{
    let repositories: Vec<String> = repositories.into_iter().map(Into::into).collect();
    let scanned = repositories.len();
    let results = stream::iter(repositories.into_iter().map(|full_name| {
        let client = client.clone();
        async move {
            let result = collect_repository_activity(&client, &full_name, since, until).await;
            (full_name, result)
        }
    }))
    .buffer_unordered(concurrency.max(1))
    .collect::<Vec<_>>()
    .await;

    let mut events = Vec::new();
    let mut failures = Vec::new();
    let mut with_activity = 0usize;

    for (repository, result) in results {
        match result {
            Ok(activity) => {
                if !activity.events.is_empty() {
                    with_activity += 1;
                }
                events.extend(activity.events);
            }
            Err(error) => failures.push(CollectionFailure {
                repository,
                reason: error.to_string(),
            }),
        }
    }

    events.sort_unstable_by(|left, right| {
        left.occurred_at
            .cmp(&right.occurred_at)
            .then_with(|| left.id.cmp(&right.id))
    });
    failures.sort_unstable_by(|left, right| left.repository.cmp(&right.repository));

    CollectionBatch {
        events,
        status: CollectionStatus {
            repositories_scanned: scanned,
            repositories_with_activity: with_activity,
            failures,
        },
    }
}

struct EventPayload {
    kind: ActivityType,
    title: String,
    occurred_at: DateTime<Utc>,
    actor: Option<String>,
    url: Option<String>,
    metadata: Value,
}

fn event(repository: &str, owner: &str, id: String, payload: EventPayload) -> ActivityEvent {
    ActivityEvent {
        id,
        kind: payload.kind,
        repository: repository.to_owned(),
        owner: owner.to_owned(),
        title: payload.title,
        occurred_at: payload.occurred_at,
        actor: payload.actor,
        url: payload.url,
        metadata: payload.metadata,
    }
}

fn string_field(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn nested_string(value: &Value, path: &[&str]) -> Option<String> {
    path.iter()
        .try_fold(value, |current, key| current.get(*key))
        .and_then(Value::as_str)
        .map(str::to_owned)
}

fn number_field(value: &Value, key: &str) -> Option<u64> {
    value.get(key).and_then(Value::as_u64)
}

fn in_window(
    timestamp: Option<&str>,
    since: DateTime<Utc>,
    until: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    let parsed = DateTime::parse_from_rfc3339(timestamp?)
        .ok()?
        .with_timezone(&Utc);
    (parsed >= since && parsed <= until).then_some(parsed)
}

#[cfg(test)]
mod tests {
    use super::in_window;
    use chrono::{TimeZone, Utc};

    #[test]
    fn timestamp_filter_is_inclusive_and_utc_normalized() {
        let since = Utc.with_ymd_and_hms(2026, 12, 21, 0, 0, 0).unwrap();
        let until = Utc.with_ymd_and_hms(2026, 12, 21, 23, 59, 59).unwrap();
        assert_eq!(
            in_window(Some("2026-12-21T23:00:00+01:00"), since, until),
            Some(Utc.with_ymd_and_hms(2026, 12, 21, 22, 0, 0).unwrap())
        );
        assert!(in_window(Some("2026-12-22T00:00:00Z"), since, until).is_none());
    }
}
