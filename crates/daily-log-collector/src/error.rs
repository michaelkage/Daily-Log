use thiserror::Error;

#[derive(Debug, Error)]
pub enum CollectorError {
    #[error("invalid repository name: {0}")]
    InvalidRepository(String),
    #[error("collection window starts after it ends")]
    InvalidWindow,
    #[error(transparent)]
    GitHub(#[from] daily_log_github::GitHubError),
}
