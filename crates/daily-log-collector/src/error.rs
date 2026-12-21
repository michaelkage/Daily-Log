use thiserror::Error;

#[derive(Debug, Error)]
pub enum CollectorError {
    #[error("invalid repository name: {0}")]
    InvalidRepository(String),
    #[error(transparent)]
    GitHub(#[from] daily_log_github::GitHubError),
}
