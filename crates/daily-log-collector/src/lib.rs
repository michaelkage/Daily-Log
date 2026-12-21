//! Concurrent repository activity collection and normalized snapshot event mapping.

mod collector;
mod error;
mod model;

pub use collector::{collect_repositories, collect_repository_activity};
pub use error::CollectorError;
pub use model::{CollectionBatch, RepositoryActivity, RepositoryMetadata};
