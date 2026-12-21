//! Stable domain types and validation for Daily-Log's versioned JSON contract.

mod model;
mod validation;

pub use model::{
    ActivityEvent, ActivitySnapshot, ActivityType, CollectionFailure, CollectionStatus,
    SnapshotWindow, ACTIVITY_SCHEMA_VERSION,
};
pub use validation::{validate_snapshot, ValidationError};
