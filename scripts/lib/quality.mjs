export function summarizeSnapshotQuality(expectedDates, snapshots, { now = new Date(), freshnessThresholdHours = 36 } = {}) {
  const expected = [...new Set(expectedDates)].sort();
  const valid = snapshots.filter(Boolean);
  const availableDates = new Set(valid.map((snapshot) => snapshot.date).filter(Boolean));
  const missingDates = expected.filter((date) => !availableDates.has(date));
  const partialDates = valid.filter((snapshot) => Array.isArray(snapshot.collection?.failures) && snapshot.collection.failures.length > 0).map((snapshot) => snapshot.date).filter(Boolean);
  const timestamps = valid.map((snapshot) => Date.parse(snapshot.generated_at)).filter(Number.isFinite);
  const latestTimestamp = timestamps.length ? Math.max(...timestamps) : null;
  const ageHours = latestTimestamp === null ? null : Math.max(0, (now.getTime() - latestTimestamp) / 3600000);
  const freshness = latestTimestamp === null ? "unknown" : ageHours <= freshnessThresholdHours ? "fresh" : "stale";
  return {
    status: missingDates.length || partialDates.length || freshness !== "fresh" ? "degraded" : "healthy",
    freshness,
    latest_snapshot_at: latestTimestamp === null ? null : new Date(latestTimestamp).toISOString(),
    snapshot_age_hours: ageHours === null ? null : Math.round(ageHours * 10) / 10,
    freshness_threshold_hours: freshnessThresholdHours,
    expected_days: expected.length,
    available_days: availableDates.size,
    coverage_percent: expected.length ? Math.round(availableDates.size / expected.length * 100) : 100,
    missing_dates: missingDates,
    partial_dates: [...new Set(partialDates)].sort(),
    failed_repository_scans: valid.reduce((total, snapshot) => total + (snapshot.collection?.failures?.length ?? 0), 0),
  };
}
