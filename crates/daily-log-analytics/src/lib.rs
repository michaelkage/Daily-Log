//! Single-pass, typed analytics over normalized activity events.

use chrono::{DateTime, Datelike, Timelike};
use chrono_tz::Tz;
use daily_log_core::{ActivityEvent, ActivityType};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RepositoryCount {
    pub repository: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DayCount {
    pub date: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WeekdayCount {
    pub weekday: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HourCount {
    pub hour: u8,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RepositoryTypeCount {
    pub repository: String,
    #[serde(rename = "type")]
    pub kind: ActivityType,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ActivitySummary {
    pub by_type: TypeCounts,
    pub by_repository: Vec<RepositoryCount>,
    pub by_day: Vec<DayCount>,
    pub by_weekday: Vec<WeekdayCount>,
    pub by_hour: Vec<HourCount>,
    pub by_repository_type: Vec<RepositoryTypeCount>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TypeCounts {
    pub commit: u64,
    pub pull_request: u64,
    pub issue: u64,
    pub release: u64,
}

impl Default for TypeCounts {
    fn default() -> Self {
        Self {
            commit: 0,
            pull_request: 0,
            issue: 0,
            release: 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct RepositoryTypeKey<'a> {
    repository: &'a str,
    kind: ActivityType,
}

pub fn aggregate_activity(events: &[ActivityEvent], timezone: Tz) -> ActivitySummary {
    let mut by_type = TypeCounts::default();
    let mut repositories: HashMap<&str, u64> = HashMap::with_capacity(events.len().min(256));
    let mut days: HashMap<u32, u64> = HashMap::with_capacity(events.len().min(512));
    let mut weekdays: [u64; 7] = [0; 7];
    let mut hours: [u64; 24] = [0; 24];
    let mut repository_types: HashMap<RepositoryTypeKey<'_>, u64> =
        HashMap::with_capacity(events.len().min(512));

    for event in events {
        increment_type(&mut by_type, event.kind);
        *repositories.entry(event.repository.as_str()).or_default() += 1;

        let local: DateTime<Tz> = event.occurred_at.with_timezone(&timezone);
        let day = local.year() as u32 * 10_000 + local.month() * 100 + local.day();
        *days.entry(day).or_default() += 1;
        weekdays[local.weekday().num_days_from_monday() as usize] += 1;
        hours[local.hour() as usize] += 1;
        *repository_types
            .entry(RepositoryTypeKey {
                repository: event.repository.as_str(),
                kind: event.kind,
            })
            .or_default() += 1;
    }

    let mut by_repository: Vec<_> = repositories
        .into_iter()
        .map(|(repository, count)| RepositoryCount {
            repository: repository.to_owned(),
            count,
        })
        .collect();
    by_repository.sort_unstable_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| a.repository.cmp(&b.repository))
    });

    let mut by_day: Vec<_> = days
        .into_iter()
        .map(|(date, count)| DayCount {
            date: format!(
                "{:04}-{:02}-{:02}",
                date / 10_000,
                (date / 100) % 100,
                date % 100
            ),
            count,
        })
        .collect();
    by_day.sort_unstable_by(|a, b| a.date.cmp(&b.date));

    const WEEKDAY_NAMES: [&str; 7] = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ];
    let by_weekday = WEEKDAY_NAMES
        .into_iter()
        .zip(weekdays)
        .filter(|(_, count)| *count > 0)
        .map(|(weekday, count)| WeekdayCount {
            weekday: weekday.to_owned(),
            count,
        })
        .collect();
    let by_hour = hours
        .into_iter()
        .enumerate()
        .filter(|(_, count)| *count > 0)
        .map(|(hour, count)| HourCount {
            hour: hour as u8,
            count,
        })
        .collect();

    let mut by_repository_type: Vec<_> = repository_types
        .into_iter()
        .map(|(key, count)| RepositoryTypeCount {
            repository: key.repository.to_owned(),
            kind: key.kind,
            count,
        })
        .collect();
    by_repository_type.sort_unstable_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| a.repository.cmp(&b.repository))
            .then_with(|| a.kind.cmp(&b.kind))
    });

    ActivitySummary {
        by_type,
        by_repository,
        by_day,
        by_weekday,
        by_hour,
        by_repository_type,
    }
}

fn increment_type(counts: &mut TypeCounts, kind: ActivityType) {
    match kind {
        ActivityType::Commit => counts.commit += 1,
        ActivityType::PullRequest => counts.pull_request += 1,
        ActivityType::Issue => counts.issue += 1,
        ActivityType::Release => counts.release += 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{TimeZone, Utc};
    use serde_json::json;

    fn event(id: &str, repository: &str, kind: ActivityType, at: &str) -> ActivityEvent {
        ActivityEvent {
            id: id.into(),
            kind,
            repository: repository.into(),
            owner: repository.split('/').next().unwrap().into(),
            title: String::new(),
            occurred_at: DateTime::parse_from_rfc3339(at)
                .unwrap()
                .with_timezone(&Utc),
            actor: None,
            url: None,
            metadata: json!({}),
        }
    }

    #[test]
    fn aggregates_counts_and_lagos_calendar_fields() {
        let events = vec![
            event(
                "1",
                "michaelkage/Daily-Log",
                ActivityType::Commit,
                "2026-12-21T22:00:00Z",
            ),
            event(
                "2",
                "michaelkage/Daily-Log",
                ActivityType::Issue,
                "2026-12-21T23:00:00Z",
            ),
            event(
                "3",
                "michaelkage/Axiom",
                ActivityType::Release,
                "2026-12-20T23:00:00Z",
            ),
        ];
        let result = aggregate_activity(&events, chrono_tz::Africa::Lagos);
        assert_eq!(result.by_type.commit, 1);
        assert_eq!(result.by_type.issue, 1);
        assert_eq!(result.by_repository.len(), 2);
        assert_eq!(result.by_day.iter().map(|day| day.count).sum::<u64>(), 3);
        assert_eq!(result.by_hour.iter().map(|hour| hour.count).sum::<u64>(), 3);
        assert_eq!(
            Utc.with_ymd_and_hms(2026, 12, 21, 22, 0, 0)
                .unwrap()
                .with_timezone(&chrono_tz::Africa::Lagos)
                .hour(),
            23
        );
    }
}
