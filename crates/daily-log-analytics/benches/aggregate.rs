use chrono::{DateTime, Utc};
use criterion::{black_box, criterion_group, criterion_main, Criterion};
use daily_log_analytics::aggregate_activity;
use daily_log_core::{ActivityEvent, ActivityType};
use serde_json::json;

fn dataset(size: usize) -> Vec<ActivityEvent> {
    (0..size)
        .map(|index| ActivityEvent {
            id: format!("repo:commit:{index}"),
            kind: match index % 4 {
                0 => ActivityType::Commit,
                1 => ActivityType::PullRequest,
                2 => ActivityType::Issue,
                _ => ActivityType::Release,
            },
            repository: format!("owner/repo-{}", index % 32),
            owner: "owner".into(),
            title: "benchmark event".into(),
            occurred_at: DateTime::parse_from_rfc3339("2026-12-21T12:30:00Z")
                .unwrap()
                .with_timezone(&Utc),
            actor: None,
            url: None,
            metadata: json!({}),
        })
        .collect()
}

fn aggregate_benchmark(c: &mut Criterion) {
    let mut group = c.benchmark_group("aggregate_activity");
    for size in [1_000usize, 10_000, 100_000] {
        let events = dataset(size);
        group.throughput(criterion::Throughput::Elements(size as u64));
        group.bench_with_input(format!("{size}_events"), &events, |b, events| {
            b.iter(|| aggregate_activity(black_box(events), chrono_tz::Africa::Lagos));
        });
    }
    group.finish();
}

criterion_group!(benches, aggregate_benchmark);
criterion_main!(benches);
