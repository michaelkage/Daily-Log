import test from "node:test";
import assert from "node:assert/strict";
import { aggregateActivity, buildHistoricalTrends, buildPortfolioFocus, buildProjectLifecycle } from "../lib/analytics.mjs";

test("aggregates event dimensions using the configured timezone", () => {
  const result = aggregateActivity([
    { type: "commit", repository: "owner/a", occurred_at: "2026-12-16T23:30:00.000Z" },
    { type: "pull_request", repository: "owner/a", occurred_at: "2026-12-17T00:15:00.000Z" },
    { type: "issue", repository: "owner/b", occurred_at: "2026-12-17T13:00:00.000Z" },
  ], "Africa/Lagos");
  assert.deepEqual(result.by_type, { commit: 1, pull_request: 1, issue: 1, release: 0 });
  assert.deepEqual(result.by_day, [{ date: "2026-12-17", count: 3 }]);
  assert.deepEqual(result.by_repository, [{ repository: "owner/a", count: 2 }, { repository: "owner/b", count: 1 }]);
  assert.deepEqual(result.by_hour, [{ hour: 0, count: 1 }, { hour: 1, count: 1 }, { hour: 14, count: 1 }]);
  assert.deepEqual(result.by_weekday, [{ weekday: "Thursday", count: 3 }]);
  assert.equal(result.by_repository_type.length, 3);
});

test("ignores malformed events and breaks ties deterministically", () => {
  const result = aggregateActivity([
    null,
    { type: "commit", repository: "owner/z", occurred_at: "not-a-date" },
    { type: "commit", repository: "owner/b", occurred_at: "2026-01-01T12:00:00Z" },
    { type: "commit", repository: "owner/a", occurred_at: "2026-01-01T12:00:00Z" },
  ]);
  assert.deepEqual(result.by_repository.map(item => item.repository), ["owner/a", "owner/b"]);
  assert.equal(result.by_day.length, 1);
});

test("rejects invalid aggregation arguments", () => {
  assert.throws(() => aggregateActivity(null), /events must be an array/);
  assert.throws(() => aggregateActivity([], ""), /timezone/);
});

test("builds timezone-aware weekly and monthly periods with completed-period comparisons", () => {
  const events = [
    { occurred_at: "2026-11-30T23:30:00Z" },
    { occurred_at: "2026-12-01T00:30:00Z" },
    { occurred_at: "2026-12-07T12:00:00Z" },
    { occurred_at: "2026-12-14T12:00:00Z" },
    { occurred_at: "2026-12-17T12:00:00Z" },
  ];
  const result = buildHistoricalTrends(events, "Africa/Lagos", { from: "2026-11-30", to: "2026-12-17" });
  assert.deepEqual(result.weekly.map(({ start, count, complete }) => ({ start, count, complete })), [
    { start: "2026-11-30", count: 2, complete: true },
    { start: "2026-12-07", count: 1, complete: true },
    { start: "2026-12-14", count: 2, complete: false },
  ]);
  assert.deepEqual(result.monthly.map(({ start, count, complete }) => ({ start, count, complete })), [
    { start: "2026-11-01", count: 0, complete: false },
    { start: "2026-12-01", count: 5, complete: false },
  ]);
  assert.deepEqual(result.comparisons.week, {
    current: { start: "2026-12-07", end: "2026-12-13", count: 1 },
    previous: { start: "2026-11-30", end: "2026-12-06", count: 2 },
    change: -1,
    change_percent: -50,
  });
  assert.equal(result.comparisons.month, null);
});

test("period comparisons handle zero baselines and sparse activity", () => {
  const result = buildHistoricalTrends([
    { occurred_at: "2026-10-01T12:00:00Z" },
    { occurred_at: "2026-12-01T12:00:00Z" },
  ], "UTC", { from: "2026-10-01", to: "2026-12-31" });
  assert.equal(result.monthly.length, 3);
  assert.equal(result.comparisons.month.change, 1);
  assert.equal(result.comparisons.month.change_percent, null);
  assert.equal(result.weekly.every((period) => period.count >= 0), true);
});

test("rejects invalid historical trend ranges", () => {
  assert.throws(() => buildHistoricalTrends([], "UTC", { from: "2026-02-30", to: "2026-03-01" }), /valid ordered/);
  assert.throws(() => buildHistoricalTrends([], "UTC", { from: "2026-03-02", to: "2026-03-01" }), /valid ordered/);
});

test("builds repository-level weekly and monthly activity trends", () => {
  const result = buildHistoricalTrends([
    { repository: "owner/a", occurred_at: "2026-11-30T12:00:00Z" },
    { repository: "owner/a", occurred_at: "2026-12-01T12:00:00Z" },
    { repository: "owner/b", occurred_at: "2026-12-02T12:00:00Z" },
    { repository: "owner/b", occurred_at: "2026-12-08T12:00:00Z" },
  ], "UTC", { from: "2026-11-30", to: "2026-12-17" });
  assert.deepEqual(result.repository_weekly.map(item => ({
    repository: item.repository,
    counts: item.periods.map(period => period.count),
  })), [
    { repository: "owner/a", counts: [2, 0, 0] },
    { repository: "owner/b", counts: [1, 1, 0] },
  ]);
  assert.deepEqual(result.repository_monthly.map(item => ({
    repository: item.repository,
    counts: item.periods.map(period => period.count),
  })), [
    { repository: "owner/a", counts: [1, 1] },
    { repository: "owner/b", counts: [0, 2] },
  ]);
});


test("includes per-repository event composition in weekly and monthly periods", () => {
  const result = buildHistoricalTrends([
    { repository: "owner/a", type: "commit", occurred_at: "2026-11-30T12:00:00Z" },
    { repository: "owner/a", type: "pull_request", occurred_at: "2026-12-01T12:00:00Z" },
    { repository: "owner/a", type: "issue", occurred_at: "2026-12-02T12:00:00Z" },
    { repository: "owner/a", type: "commit", occurred_at: "2026-12-08T12:00:00Z" },
  ], "UTC", { from: "2026-11-30", to: "2026-12-17" });
  const weekly = result.repository_weekly.find(item => item.repository === "owner/a");
  assert.deepEqual(weekly.periods.map(period => period.by_type), [
    { commit: 1, pull_request: 1, issue: 1, release: 0 },
    { commit: 1, pull_request: 0, issue: 0, release: 0 },
    { commit: 0, pull_request: 0, issue: 0, release: 0 },
  ]);
  const monthly = result.repository_monthly.find(item => item.repository === "owner/a");
  assert.deepEqual(monthly.periods.map(period => period.by_type), [
    { commit: 1, pull_request: 0, issue: 0, release: 0 },
    { commit: 1, pull_request: 1, issue: 1, release: 0 },
  ]);
});


test("portfolio focus identifies repositories gaining and losing activity", () => {
  const weeks = [
    { start: "2026-11-02", end: "2026-11-08", count: 10, complete: true },
    { start: "2026-11-09", end: "2026-11-15", count: 10, complete: true },
    { start: "2026-11-16", end: "2026-11-22", count: 10, complete: true },
    { start: "2026-11-23", end: "2026-11-29", count: 10, complete: true },
    { start: "2026-11-30", end: "2026-12-06", count: 99, complete: false },
  ];
  const focus = buildPortfolioFocus([
    { repository: "owner/growing", periods: weeks.map((p,i)=>({start:p.start,count:[1,1,5,5,99][i]})) },
    { repository: "owner/shrinking", periods: weeks.map((p,i)=>({start:p.start,count:[9,9,5,5,0][i]})) },
  ], weeks);
  assert.equal(focus.available, true);
  assert.equal(focus.repositories.find(item=>item.repository==="owner/growing").direction,"gaining");
  assert.equal(focus.repositories.find(item=>item.repository==="owner/growing").change,8);
  assert.equal(focus.repositories.find(item=>item.repository==="owner/shrinking").direction,"losing");
  assert.equal(focus.repositories.find(item=>item.repository==="owner/shrinking").change,-8);
  assert.equal(focus.comparison.total_change,0);
});

test("portfolio focus requires four complete weeks and handles zero baselines", () => {
  assert.equal(buildPortfolioFocus([], [{complete:true},{complete:true},{complete:true}]).available,false);
  const weeks = [
    {start:"2026-01-05",end:"2026-01-11",complete:true,count:0},
    {start:"2026-01-12",end:"2026-01-18",complete:true,count:0},
    {start:"2026-01-19",end:"2026-01-25",complete:true,count:4},
    {start:"2026-01-26",end:"2026-02-01",complete:true,count:6},
  ];
  const focus=buildPortfolioFocus([{repository:"owner/new",periods:weeks.map((p,i)=>({start:p.start,count:i<2?0:i===2?4:6}))}],weeks);
  assert.equal(focus.repositories[0].change,10);
  assert.equal(focus.repositories[0].change_percent,null);
  assert.equal(focus.repositories[0].direction,"gaining");
  assert.equal(focus.comparison.total_change_percent,null);
});


test("classifies emerging, sustained, dormant and returning projects from complete weeks", () => {
  const weeks = Array.from({ length: 5 }, (_, index) => ({
    start: ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"][index],
    end: ["2026-10-11", "2026-10-18", "2026-10-25", "2026-11-01", "2026-11-08"][index],
    complete: true,
  }));
  const project = (repository, counts) => ({
    repository,
    periods: weeks.map((period, index) => ({ ...period, count: counts[index] })),
  });
  const result = buildProjectLifecycle([
    project("owner/emerging", [0, 0, 0, 0, 3]),
    project("owner/sustained", [2, 1, 2, 0, 4]),
    project("owner/dormant", [3, 2, 0, 0, 0]),
    project("owner/returning", [2, 0, 0, 0, 5]),
    project("owner/intermittent", [1, 0, 1, 0, 0]),
  ], weeks);
  assert.equal(result.available, true);
  assert.deepEqual(result.groups.emerging.map(item => item.repository), ["owner/emerging"]);
  assert.deepEqual(result.groups.sustained.map(item => item.repository), ["owner/sustained"]);
  assert.deepEqual(result.groups.dormant.map(item => item.repository), ["owner/dormant", "owner/intermittent"]);
  assert.deepEqual(result.groups.returning.map(item => item.repository), ["owner/returning"]);
  assert.equal(result.groups.returning[0].weeks_since_activity, 0);
  const trend = repository => result.profiles.find(item => item.repository === repository);
  assert.equal(trend("owner/emerging").status, "new_activity");
  assert.equal(trend("owner/sustained").status, "growing");
  assert.equal(trend("owner/dormant").status, "declining");
  assert.equal(trend("owner/intermittent").status, "insufficient_signal");
  assert.equal(trend("owner/sustained").previous_window_events, 3);
  assert.equal(trend("owner/sustained").current_window_events, 4);
});

test("project lifecycle uses five calendar weeks, including the current partial week", () => {
  const weeks = Array.from({ length: 4 }, () => ({ complete: true }));
  weeks.push({ complete: false });
  const result = buildProjectLifecycle([], weeks);
  assert.equal(result.available, true);
  assert.equal(result.comparison.weeks, 5);
  assert.throws(() => buildProjectLifecycle(null, []), /must be arrays/);
});

test("lifecycle reports current-week activity and the exact latest activity date", () => {
  const events = [
    { repository: "owner/campus", type: "commit", occurred_at: "2026-11-24T12:00:00Z" },
    { repository: "owner/campus", type: "commit", occurred_at: "2026-12-01T12:00:00Z" },
    { repository: "owner/campus", type: "commit", occurred_at: "2026-12-08T12:00:00Z" },
    { repository: "owner/campus", type: "commit", occurred_at: "2026-12-15T12:00:00Z" },
    { repository: "owner/campus", type: "pull_request", occurred_at: "2026-12-24T12:00:00Z" },
  ];
  const result = buildHistoricalTrends(events, "UTC", { from: "2026-11-23", to: "2026-12-24" });
  const campus = result.project_lifecycle.groups.sustained.find(item => item.repository === "owner/campus");
  assert.ok(campus);
  assert.equal(campus.latest_week_events, 1);
  assert.equal(campus.active_weeks_recent, 5);
  assert.equal(campus.last_active_date, "2026-12-24");
  assert.equal(campus.window.end, "2026-12-24");
});

test("portfolio focus reports project breadth, new activity and concentration shifts", () => {
  const weeks = [
    { start: "2026-11-02", end: "2026-11-08", count: 10, complete: true },
    { start: "2026-11-09", end: "2026-11-15", count: 10, complete: true },
    { start: "2026-11-16", end: "2026-11-22", count: 10, complete: true },
    { start: "2026-11-23", end: "2026-11-29", count: 10, complete: true },
  ];
  const project = (repository, counts) => ({
    repository,
    periods: weeks.map((period, index) => ({ ...period, count: counts[index] })),
  });
  const result = buildPortfolioFocus([
    project("owner/steady", [5, 5, 5, 5]),
    project("owner/cooling", [5, 5, 0, 0]),
    project("owner/new", [0, 0, 5, 5]),
    project("owner/quiet", [0, 0, 0, 0]),
  ], weeks);
  assert.equal(result.portfolio.previous_active_repositories, 2);
  assert.equal(result.portfolio.current_active_repositories, 2);
  assert.deepEqual(result.portfolio.newly_active_repositories, ["owner/new"]);
  assert.deepEqual(result.portfolio.inactive_repositories, ["owner/cooling"]);
  assert.equal(result.portfolio.top_three_share_previous_percent, 100);
  assert.equal(result.portfolio.top_three_share_current_percent, 100);
  assert.equal(result.portfolio.top_three_share_change_points, 0);
  assert.equal(result.portfolio.concentration_previous, 0.5);
  assert.equal(result.portfolio.concentration_current, 0.5);
});


test("recognizes material declines even when the current window falls below the signal floor", () => {
  const weeks = Array.from({ length: 5 }, (_, index) => ({
    start: ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"][index],
    end: ["2026-11-22", "2026-11-29", "2026-12-06", "2026-12-13", "2026-12-20"][index],
    complete: true,
  }));
  const project = (repository, counts) => ({
    repository,
    periods: weeks.map((period, index) => ({ ...period, count: counts[index] })),
  });
  const result = buildProjectLifecycle([
    project("owner/material-decline", [100, 100, 100, 1, 1]),
    project("owner/low-volume", [1, 1, 1, 1, 1]),
  ], weeks);
  const trend = repository => result.profiles.find(item => item.repository === repository);
  assert.equal(trend("owner/material-decline").status, "declining");
  assert.equal(trend("owner/material-decline").change, -198);
  assert.equal(trend("owner/low-volume").status, "insufficient_signal");
});
