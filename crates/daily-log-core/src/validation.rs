use crate::{ActivitySnapshot, ACTIVITY_SCHEMA_VERSION};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ValidationError {
    #[error("unsupported schema_version: {0}")]
    UnsupportedSchema(u32),
    #[error("owner must be a valid GitHub owner")]
    InvalidOwner,
    #[error("window.since must not be after window.until")]
    InvalidWindow,
    #[error("window.timezone is required")]
    MissingTimezone,
    #[error("total_events ({declared}) does not equal events.len() ({actual})")]
    EventCountMismatch { declared: usize, actual: usize },
    #[error("events[{index}].id is empty")]
    EmptyEventId { index: usize },
    #[error("events[{index}].id is duplicated")]
    DuplicateEventId { index: usize },
    #[error("events[{index}].repository must be owner/repository")]
    InvalidRepository { index: usize },
    #[error("events[{index}].owner does not match repository owner")]
    OwnerMismatch { index: usize },
    #[error("events[{index}].url must use HTTPS")]
    InvalidUrl { index: usize },
}

pub fn validate_snapshot(snapshot: &ActivitySnapshot) -> Result<(), Vec<ValidationError>> {
    let mut errors = Vec::new();

    if snapshot.schema_version != ACTIVITY_SCHEMA_VERSION {
        errors.push(ValidationError::UnsupportedSchema(snapshot.schema_version));
    }
    if !valid_owner(&snapshot.owner) {
        errors.push(ValidationError::InvalidOwner);
    }
    if snapshot.window.since > snapshot.window.until {
        errors.push(ValidationError::InvalidWindow);
    }
    if snapshot.window.timezone.trim().is_empty() {
        errors.push(ValidationError::MissingTimezone);
    }
    if snapshot.total_events != snapshot.events.len() {
        errors.push(ValidationError::EventCountMismatch {
            declared: snapshot.total_events,
            actual: snapshot.events.len(),
        });
    }

    let mut ids = std::collections::HashSet::with_capacity(snapshot.events.len());
    for (index, event) in snapshot.events.iter().enumerate() {
        if event.id.trim().is_empty() {
            errors.push(ValidationError::EmptyEventId { index });
        } else if !ids.insert(event.id.as_str()) {
            errors.push(ValidationError::DuplicateEventId { index });
        }

        let mut parts = event.repository.split('/');
        let repository_owner = parts.next().unwrap_or_default();
        let repository_name = parts.next().unwrap_or_default();
        if repository_owner.is_empty() || repository_name.is_empty() || parts.next().is_some() {
            errors.push(ValidationError::InvalidRepository { index });
        } else if event.owner != repository_owner {
            errors.push(ValidationError::OwnerMismatch { index });
        }

        if event
            .url
            .as_deref()
            .is_some_and(|url| !url.starts_with("https://"))
        {
            errors.push(ValidationError::InvalidUrl { index });
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

fn valid_owner(owner: &str) -> bool {
    !owner.is_empty()
        && owner.len() <= 39
        && owner
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        && !owner.starts_with('-')
        && !owner.ends_with('-')
}
