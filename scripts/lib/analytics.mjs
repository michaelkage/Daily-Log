const EVENT_TYPES = ["commit", "pull_request", "issue", "release"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function aggregateActivity(events, timezone = "Africa/Lagos") {
  if (!Array.isArray(events)) throw new TypeError("events must be an array");
  if (typeof timezone !== "string" || !timezone.trim()) throw new TypeError("timezone must be a non-empty string");
  const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const weekdayFormatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long" });
  const hourFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" });
  const byType = Object.fromEntries(EVENT_TYPES.map((type) => [type, 0]));
  const repositories = new Map(), days = new Map(), weekdays = new Map(), hours = new Map(), repositoryTypes = new Map();
  for (const event of events) {
    if (!event || typeof event !== "object" || typeof event.occurred_at !== "string" || typeof event.repository !== "string" || typeof event.type !== "string") continue;
    const timestamp = Date.parse(event.occurred_at);
    if (!Number.isFinite(timestamp)) continue;
    const date = new Date(timestamp);
    byType[event.type] = (byType[event.type] || 0) + 1;
    repositories.set(event.repository, (repositories.get(event.repository) || 0) + 1);
    const day = dayFormatter.format(date), weekday = weekdayFormatter.format(date), hour = Number(hourFormatter.format(date));
    days.set(day, (days.get(day) || 0) + 1);
    weekdays.set(weekday, (weekdays.get(weekday) || 0) + 1);
    hours.set(hour, (hours.get(hour) || 0) + 1);
    const key = JSON.stringify([event.repository, event.type]);
    repositoryTypes.set(key, (repositoryTypes.get(key) || 0) + 1);
  }
  return {
    by_type: byType,
    by_repository: [...repositories].map(([repository, count]) => ({ repository, count })).sort((a, b) => b.count - a.count || a.repository.localeCompare(b.repository)),
    by_day: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })),
    by_weekday: [...weekdays].sort(([a], [b]) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b)).map(([weekday, count]) => ({ weekday, count })),
    by_hour: [...hours].sort(([a], [b]) => a - b).map(([hour, count]) => ({ hour, count })),
    by_repository_type: [...repositoryTypes].map(([key, count]) => { const [repository, type] = JSON.parse(key); return { repository, type, count }; }).sort((a, b) => b.count - a.count || a.repository.localeCompare(b.repository) || a.type.localeCompare(b.type)),
  };
}

export function buildHistoricalTrends(events, timezone = "Africa/Lagos", { from, to } = {}) {
  if (!Array.isArray(events)) throw new TypeError("events must be an array");
  if (typeof timezone !== "string" || !timezone.trim()) throw new TypeError("timezone must be a non-empty string");
  if (!isDateKey(from) || !isDateKey(to) || from > to) throw new TypeError("from and to must be valid ordered YYYY-MM-DD dates");
  const dateFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const counts = new Map();
  const repositoryCounts = new Map();
  const repositoryTypeCounts = new Map();
  const repositoryLastActiveDates = new Map();
  for (const event of events) {
    if (!event || typeof event.occurred_at !== "string") continue;
    const timestamp = Date.parse(event.occurred_at);
    if (!Number.isFinite(timestamp)) continue;
    const day = dateFormatter.format(new Date(timestamp));
    if (day < from || day > to) continue;
    counts.set(day, (counts.get(day) || 0) + 1);
    if (typeof event.repository === "string" && event.repository.trim()) {
      const key = JSON.stringify([event.repository, day]);
      repositoryCounts.set(key, (repositoryCounts.get(key) || 0) + 1);
      if (day > (repositoryLastActiveDates.get(event.repository) || "")) repositoryLastActiveDates.set(event.repository, day);
      const typeKey = JSON.stringify([event.repository, day, event.type]);
      repositoryTypeCounts.set(typeKey, (repositoryTypeCounts.get(typeKey) || 0) + 1);
    }
  }

  const start = new Date(from + "T00:00:00.000Z");
  const end = new Date(to + "T00:00:00.000Z");
  const weekStart = new Date(start);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  const weekly = [];
  for (let cursor = weekStart; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    const periodStart = keyFromDate(cursor);
    const periodEndDate = new Date(cursor);
    periodEndDate.setUTCDate(periodEndDate.getUTCDate() + 6);
    const periodEnd = keyFromDate(periodEndDate);
    weekly.push({
      start: periodStart,
      end: periodEnd,
      count: countDays(counts, periodStart, periodEnd),
      complete: periodStart >= from && periodEnd <= to,
    });
  }

  const monthly = [];
  const monthCursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (monthCursor <= end) {
    const year = monthCursor.getUTCFullYear(), month = monthCursor.getUTCMonth();
    const periodStart = keyFromDate(monthCursor);
    const periodEnd = keyFromDate(new Date(Date.UTC(year, month + 1, 0)));
    monthly.push({
      start: periodStart,
      end: periodEnd,
      count: countDays(counts, periodStart, periodEnd),
      complete: periodStart >= from && periodEnd <= to,
    });
    monthCursor.setUTCMonth(monthCursor.getUTCMonth() + 1);
  }

  const repositoryNames = [...new Set([...repositoryCounts.keys()].map((key) => JSON.parse(key)[0]))].sort();
  const repository_weekly = repositoryNames.map((repository) => ({
    repository,
    periods: weekly.map((period) => ({ start: period.start, end: period.end, count: countRepositoryDays(repositoryCounts, repository, period.start, period.end), by_type: countRepositoryTypes(repositoryTypeCounts, repository, period.start, period.end), complete: period.complete })),
  }));
  const repository_monthly = repositoryNames.map((repository) => ({
    repository,
    periods: monthly.map((period) => ({ start: period.start, end: period.end, count: countRepositoryDays(repositoryCounts, repository, period.start, period.end), by_type: countRepositoryTypes(repositoryTypeCounts, repository, period.start, period.end), complete: period.complete })),
  }));

  const portfolio_focus = buildPortfolioFocus(repository_weekly, weekly);
  const project_lifecycle = buildProjectLifecycle(repository_weekly, weekly, { lastActiveDates: repositoryLastActiveDates, asOf: to });

  return {
    weekly,
    monthly,
    repository_weekly,
    repository_monthly,
    portfolio_focus,
    project_lifecycle,
    comparisons: {
      week: comparePeriods(weekly.filter((period) => period.complete)),
      month: comparePeriods(monthly.filter((period) => period.complete)),
    },
  };
}

function comparePeriods(periods) {
  if (periods.length < 2) return null;
  const current = periods.at(-1), previous = periods.at(-2);
  return {
    current: { start: current.start, end: current.end, count: current.count },
    previous: { start: previous.start, end: previous.end, count: previous.count },
    change: current.count - previous.count,
    change_percent: previous.count === 0 ? null : Math.round(((current.count - previous.count) / previous.count) * 100),
  };
}

function countRepositoryTypes(counts, repository, from, to) {
  const totals = Object.fromEntries(EVENT_TYPES.map((type) => [type, 0]));
  for (const [key, count] of counts) {
    const [name, day, type] = JSON.parse(key);
    if (name === repository && day >= from && day <= to) totals[type] = (totals[type] || 0) + count;
  }
  return totals;
}

function countRepositoryDays(counts, repository, from, to) {
  let total = 0;
  for (const [key, count] of counts) {
    const [name, day] = JSON.parse(key);
    if (name === repository && day >= from && day <= to) total += count;
  }
  return total;
}

function countDays(counts, from, to) {
  let total = 0;
  for (const [day, count] of counts) if (day >= from && day <= to) total += count;
  return total;
}

function isDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && keyFromDate(date) === value;
}

function keyFromDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Compares two complete weeks with the preceding two complete weeks.
 * Portfolio share is calculated against all recorded events in each window.
 */
export function buildPortfolioFocus(repositoryWeekly, weeklyPeriods) {
  if (!Array.isArray(repositoryWeekly) || !Array.isArray(weeklyPeriods)) throw new TypeError("repositoryWeekly and weeklyPeriods must be arrays");
  const complete = weeklyPeriods.filter(period => period?.complete === true);
  if (complete.length < 4) return { available: false, reason: "insufficient_history", periods_required: 4, periods_available: complete.length, repositories: [] };
  const selected = complete.slice(-4), previousPeriods = selected.slice(0, 2), currentPeriods = selected.slice(2);
  const previousTotal = previousPeriods.reduce((sum, period) => sum + period.count, 0);
  const currentTotal = currentPeriods.reduce((sum, period) => sum + period.count, 0);
  const repositories = repositoryWeekly.map(item => {
    const byStart = new Map((item.periods || []).map(period => [period.start, period.count]));
    const previous = previousPeriods.reduce((sum, period) => sum + (byStart.get(period.start) || 0), 0);
    const current = currentPeriods.reduce((sum, period) => sum + (byStart.get(period.start) || 0), 0);
    const change = current - previous;
    const previousShare = previousTotal ? previous / previousTotal * 100 : 0;
    const currentShare = currentTotal ? current / currentTotal * 100 : 0;
    return {
      repository: item.repository, current_events: current, previous_events: previous, change,
      change_percent: previous === 0 ? null : Math.round(change / previous * 100),
      current_share_percent: Math.round(currentShare * 10) / 10,
      previous_share_percent: Math.round(previousShare * 10) / 10,
      share_change_points: Math.round((currentShare - previousShare) * 10) / 10,
      direction: change > 0 ? "gaining" : change < 0 ? "losing" : "steady",
    };
  });
  repositories.sort((a, b) => b.change - a.change || b.current_events - a.current_events || a.repository.localeCompare(b.repository));
  const previousActive = repositories.filter(item => item.previous_events > 0);
  const currentActive = repositories.filter(item => item.current_events > 0);
  const previousTopThreeShare = previousTotal
    ? previousActive.slice().sort((a, b) => b.previous_events - a.previous_events).slice(0, 3).reduce((sum, item) => sum + item.previous_events, 0) / previousTotal * 100
    : 0;
  const currentTopThreeShare = currentTotal
    ? currentActive.slice().sort((a, b) => b.current_events - a.current_events).slice(0, 3).reduce((sum, item) => sum + item.current_events, 0) / currentTotal * 100
    : 0;
  const concentration = (items, total) => total
    ? items.reduce((sum, item) => sum + (item.current_events / total) ** 2, 0)
    : 0;
  return {
    available: true,
    comparison: {
      previous: { start: previousPeriods[0].start, end: previousPeriods.at(-1).end, weeks: 2, total_events: previousTotal },
      current: { start: currentPeriods[0].start, end: currentPeriods.at(-1).end, weeks: 2, total_events: currentTotal },
      total_change: currentTotal - previousTotal,
      total_change_percent: previousTotal === 0 ? null : Math.round((currentTotal - previousTotal) / previousTotal * 100),
    },
    portfolio: {
      previous_active_repositories: previousActive.length,
      current_active_repositories: currentActive.length,
      newly_active_repositories: currentActive.filter(item => item.previous_events === 0).map(item => item.repository).sort(),
      inactive_repositories: previousActive.filter(item => item.current_events === 0).map(item => item.repository).sort(),
      top_three_share_previous_percent: Math.round(previousTopThreeShare * 10) / 10,
      top_three_share_current_percent: Math.round(currentTopThreeShare * 10) / 10,
      top_three_share_change_points: Math.round((currentTopThreeShare - previousTopThreeShare) * 10) / 10,
      concentration_previous: Math.round((previousTotal ? previousActive.reduce((sum, item) => sum + (item.previous_events / previousTotal) ** 2, 0) : 0) * 1000) / 1000,
      concentration_current: Math.round(concentration(currentActive, currentTotal) * 1000) / 1000,
    },
    repositories,
  };
}

/** Classifies repository activity using complete weeks only. */
export function buildProjectLifecycle(repositoryWeekly, weeklyPeriods, { lastActiveDates = new Map(), asOf = null } = {}) {
  if (!Array.isArray(repositoryWeekly) || !Array.isArray(weeklyPeriods)) throw new TypeError("repositoryWeekly and weeklyPeriods must be arrays");
  // Lifecycle uses the latest five calendar weeks, including the in-progress week.
  // Excluding that partial week made active repositories appear stale until Sunday.
  const selected = weeklyPeriods.slice(-5);
  if (selected.length < 5) return { available: false, reason: "insufficient_history", periods_required: 5, periods_available: selected.length, groups: { emerging: [], sustained: [], dormant: [], returning: [] } };
  const groups = { emerging: [], sustained: [], dormant: [], returning: [] };
  const profiles = [];
  for (const item of repositoryWeekly) {
    const byStart = new Map((item.periods || []).map(period => [period.start, Number(period.count) || 0]));
    const counts = selected.map(period => byStart.get(period.start) || 0);
    const totalEvents = counts.reduce((sum, count) => sum + count, 0);
    if (!totalEvents) continue;
    const latestActive = counts.at(-1) > 0;
    const hadPriorActivity = counts.slice(0, -1).some(count => count > 0);
    const lastActiveIndex = counts.findLastIndex(count => count > 0);
    const project = { repository: item.repository, total_events: totalEvents, latest_week_events: counts.at(-1), active_weeks_recent: counts.filter(count => count > 0).length, last_active_date: lastActiveDates.get(item.repository) || selected[lastActiveIndex].start, last_active_week: selected[lastActiveIndex].start, weeks_since_activity: counts.length - 1 - lastActiveIndex, window: { start: selected[0].start, end: asOf || selected.at(-1).end } };
    const previousWindowEvents = counts.slice(-4, -2).reduce((sum, count) => sum + count, 0);
    const currentWindowEvents = counts.slice(-2).reduce((sum, count) => sum + count, 0);
    const trendChange = currentWindowEvents - previousWindowEvents;
    const trendChangePercent = previousWindowEvents === 0 ? null : Math.round(trendChange / previousWindowEvents * 100);
    let trendStatus = "insufficient_signal";
    if (previousWindowEvents === 0 && currentWindowEvents > 0) trendStatus = "new_activity";
    else if (previousWindowEvents >= 2 && currentWindowEvents === 0) trendStatus = "declining";
    // A material drop below the minimum activity floor is still a decline, not missing signal.
    else if (previousWindowEvents >= 3 && currentWindowEvents < 3) trendStatus = "declining";
    else if (previousWindowEvents >= 3 && currentWindowEvents >= 3) {
      if (trendChangePercent >= 30) trendStatus = "growing";
      else if (trendChangePercent <= -30) trendStatus = "declining";
      else trendStatus = "stable";
    }
    profiles.push({
      repository: item.repository,
      status: trendStatus,
      previous_window_events: previousWindowEvents,
      current_window_events: currentWindowEvents,
      change: trendChange,
      change_percent: trendChangePercent,
      active_weeks_recent: counts.filter(count => count > 0).length,
    });
    let status = null;
    if (latestActive && counts.at(-2) === 0 && counts.at(-3) === 0 && counts.slice(0, -3).some(count => count > 0)) status = "returning";
    else if (latestActive && !hadPriorActivity) status = "emerging";
    else if (latestActive && counts.slice(-4).filter(count => count > 0).length >= 3) status = "sustained";
    else if (!latestActive && counts.at(-2) === 0 && hadPriorActivity) status = "dormant";
    if (status) groups[status].push(project);
  }
  for (const items of Object.values(groups)) items.sort((a, b) => b.latest_week_events - a.latest_week_events || b.total_events - a.total_events || a.repository.localeCompare(b.repository));
  profiles.sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.repository.localeCompare(b.repository));
  return { available: true, comparison: { start: selected[0].start, end: asOf || selected.at(-1).end, weeks: selected.length }, counts: Object.fromEntries(Object.entries(groups).map(([status, items]) => [status, items.length])), groups, profiles };
}