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
    const day = dayFormatter.format(date);
    const weekday = weekdayFormatter.format(date);
    const hour = Number(hourFormatter.format(date));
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
