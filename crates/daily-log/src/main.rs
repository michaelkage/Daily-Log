use clap::{Parser, Subcommand};
use daily_log_analytics::aggregate_activity;
use daily_log_core::{validate_snapshot, ActivitySnapshot};
use daily_log_github::{GitHubClient, GitHubClientConfig};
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
            let token = env::var("GITHUB_TOKEN")
                .map_err(|_| "GITHUB_TOKEN must be set for repository discovery")?;
            let client = GitHubClient::new(GitHubClientConfig::new(token))?;
            let repositories = client.discover_repositories().await?;
            println!("{}", serde_json::to_string_pretty(&repositories)?);
            Ok(())
        }
    }
}

fn read_snapshot(path: &Path) -> Result<ActivitySnapshot, Box<dyn std::error::Error>> {
    let bytes = fs::read(path)?;
    Ok(serde_json::from_slice(&bytes)?)
}
