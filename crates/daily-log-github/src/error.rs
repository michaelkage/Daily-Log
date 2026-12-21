use thiserror::Error;

#[derive(Debug, Error)]
pub enum GitHubError {
    #[error("GitHub API token is empty")]
    EmptyToken,
    #[error("invalid GitHub API URL: {0}")]
    InvalidUrl(String),
    #[error("GitHub request failed after retries: {0}")]
    Transport(#[from] reqwest::Error),
    #[error("GitHub API returned HTTP {status}: {message}")]
    Api { status: u16, message: String },
    #[error("GitHub pagination returned a non-array response")]
    ExpectedArray,
    #[error("GitHub pagination exceeded the configured safety limit ({0} pages)")]
    PageLimit(usize),
    #[error("GitHub API returned invalid JSON: {0}")]
    Json(#[from] serde_json::Error),
}
