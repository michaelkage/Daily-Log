use chrono::{DateTime, Utc};
use daily_log_core::{
    validate_snapshot, ActivityEvent, ActivitySnapshot, ActivityType, SnapshotWindow,
};
use serde_json::json;

fn fixture() -> ActivitySnapshot {
    ActivitySnapshot {
        schema_version: 1,
        generated_at: DateTime::parse_from_rfc3339("2026-12-21T23:00:00Z")
            .unwrap()
            .with_timezone(&Utc),
        owner: "michaelkage".into(),
        window: SnapshotWindow {
            since: DateTime::parse_from_rfc3339("2026-12-21T00:00:00Z")
                .unwrap()
                .with_timezone(&Utc),
            until: DateTime::parse_from_rfc3339("2026-12-21T23:00:00Z")
                .unwrap()
                .with_timezone(&Utc),
            timezone: "Africa/Lagos".into(),
        },
        total_events: 1,
        events: vec![ActivityEvent {
            id: "michaelkage/Daily-Log:commit:abc123".into(),
            kind: ActivityType::Commit,
            repository: "michaelkage/Daily-Log".into(),
            owner: "michaelkage".into(),
            title: "Add Rust foundation".into(),
            occurred_at: DateTime::parse_from_rfc3339("2026-12-21T22:00:00Z")
                .unwrap()
                .with_timezone(&Utc),
            actor: Some("michaelkage".into()),
            url: Some("https://github.com/michaelkage/Daily-Log/commit/abc123".into()),
            metadata: json!({"sha":"abc123"}),
        }],
        collection: None,
    }
}

#[test]
fn validates_and_round_trips_version_one_snapshot() {
    let snapshot = fixture();
    validate_snapshot(&snapshot).unwrap();
    let encoded = serde_json::to_vec(&snapshot).unwrap();
    let decoded: ActivitySnapshot = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(snapshot, decoded);
    let value: serde_json::Value = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(value["events"][0]["type"], "commit");
    assert_eq!(value["total_events"], 1);
}

#[test]
fn rejects_duplicate_ids_and_mismatched_counts() {
    let mut snapshot = fixture();
    snapshot.events.push(snapshot.events[0].clone());
    let errors = validate_snapshot(&snapshot).unwrap_err();
    assert!(errors
        .iter()
        .any(|error| error.to_string().contains("duplicated")));
    assert!(errors
        .iter()
        .any(|error| error.to_string().contains("total_events")));
}
