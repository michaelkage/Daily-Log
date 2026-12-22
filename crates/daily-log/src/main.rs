use chrono::{DateTime, Utc};
use clap::{Parser, Subcommand};
use daily_log_analytics::aggregate_activity;
use daily_log_collector::collect_repositories;
use daily_log_core::{
    validate_snapshot, ActivitySnapshot, SnapshotWindow, ACTIVITY_SCHEMA_VERSION,
};
use daily_log_github::{GitHubClient, GitHubClientConfig};
use serde_json::Value;
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::ExitCode,
};

#[derive(Debug, Parser)]
#[command(
    name = "daily-log",
    version,
    about = "Native Daily-Log data and analytics tools"
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Validate a version-1 activity snapshot without modifying it.
    Validate {
        #[arg(value_name = "SNAPSHOT")]
        snapshot: PathBuf,
    },
    /// Aggregate a snapshot's events using an IANA timezone.
    Aggregate {
        #[arg(value_name = "SNAPSHOT")]
        snapshot: PathBuf,
        #[arg(long, default_value = "Africa/Lagos")]
        timezone: String,
    },
    /// Discover all repositories visible to the authenticated GitHub account.
    Discover,
    /// Collect a complete activity window and write a version-1 snapshot.
    Collect {
        /// RFC 3339 lower bound, inclusive.
        #[arg(long)]
        since: String,
        /// RFC 3339 upper bound, inclusive.
        #[arg(long)]
        until: String,
        /// Optional repository owner filter.
        #[arg(long)]
        owner: Option<String>,
        #[arg(long, default_value = "Africa/Lagos")]
        timezone: String,
        #[arg(long, default_value_t = 4)]
        concurrency: usize,
        #[arg(long, default_value = "activity.json")]
        output: PathBuf,
    },
}

#[tokio::main]
async fn main() -> ExitCode {
    match run(Cli::parse()).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run(cli: Cli) -> Result<(), Box<dyn std::error::Error>> {
    match cli.command {
        Command::Validate { snapshot } => {
            let data = read_snapshot(&snapshot)?;
            match validate_snapshot(&data) {
                Ok(()) => {
                    println!(
                        "valid: {} events; schema v{}",
                        data.total_events, data.schema_version
                    );
                    Ok(())
                }
                Err(errors) => {
                    for error in errors {
                        eprintln!("- {error}");
                    }
                    Err("snapshot validation failed".into())
                }
            }
        }
        Command::Aggregate { snapshot, timezone } => {
            let data = read_snapshot(&snapshot)?;
            validate_snapshot(&data).map_err(|errors| {
                errors
                    .into_iter()
                    .map(|error| error.to_string())
                    .collect::<Vec<_>>()
                    .join("; ")
            })?;
            let timezone: chrono_tz::Tz = timezone.parse()?;
            let summary = aggregate_activity(&data.events, timezone);
            println!("{}", serde_json::to_string_pretty(&summary)?);
            Ok(())
        }
        Command::Discover => {
            let client = github_client()?;
            let repositories = client.discover_repositories().await?;
            println!("{}", serde_json::to_string_pretty(&repositories)?);
            Ok(())
        }
        Command::Collect {
            since,
            until,
            owner,
            timezone,
            concurrency,
            output,
        } => {
            let since = parse_timestamp(&since)?;
            let until = parse_timestamp(&until)?;
            if since > until {
                return Err("--since must not be later than --until".into());
            }
            let timezone: chrono_tz::Tz = timezone.parse()?;
            let client = github_client()?;
            let account: Value = client.get_json("user").await?;
            let account_owner = account
                .get("login")
                .and_then(Value::as_str)
                .ok_or("GitHub /user response did not include login")?
                .to_owned();

            let repositories = client
                .discover_repositories()
                .await?
                .into_iter()
                .filter(|repository| {
                    owner.as_deref().map_or(true, |filter| {
                        repository
                            .full_name
                            .split_once('/')
                            .is_some_and(|(repository_owner, _)| repository_owner == filter)
                    })
                })
                .map(|repository| repository.full_name)
                .collect::<Vec<_>>();

            let batch =
                collect_repositories(&client, repositories, since, until, concurrency).await;
            let mut events = batch.events;
            if !batch.status.failures.is_empty() && output.exists() {
                let previous = read_snapshot(&output)?;
                if previous.owner == account_owner
                    && previous.window.since == since
                    && previous.window.until == until
                {
                    let failed_repositories = batch
                        .status
                        .failures
                        .iter()
                        .map(|failure| failure.repository.as_str())
                        .collect::<std::collections::HashSet<_>>();
                    events.extend(
                        previous.events.into_iter().filter(|event| {
                            failed_repositories.contains(event.repository.as_str())
                        }),
                    );
                    events.sort_unstable_by(|left, right| {
                        left.occurred_at
                            .cmp(&right.occurred_at)
                            .then_with(|| left.id.cmp(&right.id))
                    });
                }
            }
            let snapshot = ActivitySnapshot {
                schema_version: ACTIVITY_SCHEMA_VERSION,
                generated_at: Utc::now(),
                owner: account_owner,
                window: SnapshotWindow {
                    since,
                    until,
                    timezone: timezone.to_string(),
                },
                total_events: events.len(),
                events,
                collection: Some(batch.status),
            };
            validate_snapshot(&snapshot).map_err(|errors| {
                errors
                    .into_iter()
                    .map(|error| error.to_string())
                    .collect::<Vec<_>>()
                    .join("; ")
            })?;

            let encoded = serde_json::to_vec_pretty(&snapshot)?;
            write_atomic(&output, &encoded)?;
            println!(
                "wrote {} events from {} repositories to {}",
                snapshot.total_events,
                snapshot
                    .collection
                    .as_ref()
                    .map_or(0, |status| status.repositories_scanned),
                output.display()
            );
            if let Some(collection) = &snapshot.collection {
                if !collection.failures.is_empty() {
                    eprintln!(
                        "warning: {} repositories could not be collected",
                        collection.failures.len()
                    );
                }
            }
            Ok(())
        }
    }
}

fn github_client() -> Result<GitHubClient, Box<dyn std::error::Error>> {
    let token =
        env::var("GITHUB_TOKEN").map_err(|_| "GITHUB_TOKEN must be set for GitHub operations")?;
    Ok(GitHubClient::new(GitHubClientConfig::new(token))?)
}

fn parse_timestamp(value: &str) -> Result<DateTime<Utc>, Box<dyn std::error::Error>> {
    Ok(DateTime::parse_from_rfc3339(value)?.with_timezone(&Utc))
}

fn read_snapshot(path: &Path) -> Result<ActivitySnapshot, Box<dyn std::error::Error>> {
    let bytes = fs::read(path)?;
    Ok(serde_json::from_slice(&bytes)?)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent)?;
    }
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".tmp");
    let temporary = PathBuf::from(temporary);
    fs::write(&temporary, bytes)?;
    fs::rename(temporary, path)?;
    Ok(())
}
