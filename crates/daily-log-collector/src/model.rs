use daily_log_core::{ActivityEvent, CollectionStatus};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepositoryMetadata {
    pub full_name: String,
    pub description: Option<String>,
    pub language: Option<String>,
    pub default_branch: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RepositoryActivity {
    pub repository: RepositoryMetadata,
    pub events: Vec<ActivityEvent>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CollectionBatch {
    pub events: Vec<ActivityEvent>,
    pub status: CollectionStatus,
}
