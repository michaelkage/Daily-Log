//! Bounded, retry-aware GitHub REST client with complete Link-header pagination.

mod client;
mod error;

pub use client::{GitHubClient, GitHubClientConfig};
pub use error::GitHubError;
