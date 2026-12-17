import { getConfig } from "./config.mjs";
const TIME_ZONE = getConfig().timezone;

export function getDateInTimeZone(now = new Date(), timeZone = TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
export function getNigeriaDate(now = new Date()) { return getDateInTimeZone(now, TIME_ZONE); }
export function getZonedDayWindow(now = new Date(), timeZone = TIME_ZONE) {
  const date = getDateInTimeZone(now, timeZone);
  const [year, month, day] = date.split("-").map(Number);
  const localMidnight = new Date(Date.UTC(year, month - 1, day));
  const since = new Date(localMidnight.getTime() - zoneOffsetAt(localMidnight, timeZone));
  return { date, since, until: new Date(now), timezone: timeZone };
}
export function getNigeriaDayWindow(now = new Date()) { return getZonedDayWindow(now, TIME_ZONE); }
export function getZonedDayWindowForDate(date, timeZone = TIME_ZONE) {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) throw new TypeError("date must use YYYY-MM-DD format.");
  const [year, month, day] = date.split("-").map(Number);
  const local = new Date(Date.UTC(year, month - 1, day));
  if (local.toISOString().slice(0, 10) !== date) throw new TypeError("Invalid calendar date: " + date);
  const next = new Date(local);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    date,
    since: zonedMidnight(local, timeZone),
    until: new Date(zonedMidnight(next, timeZone).getTime() - 1),
    timezone: timeZone,
  };
}
export function getNigeriaWeekWindow(now = new Date()) {
  const [year, month, day] = getNigeriaDate(now).split("-").map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const nextMonday = new Date(monday);
  nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
  const start = zonedMidnight(monday, TIME_ZONE);
  const end = zonedMidnight(nextMonday, TIME_ZONE);
  return {
    since: start, until: end,
    startDate: monday.toISOString().slice(0, 10),
    endDate: sunday.toISOString().slice(0, 10),
    timezone: TIME_ZONE,
  };
}
function zonedMidnight(utcDate, timeZone) {
  const localDate = new Date(Date.UTC(utcDate.getUTCFullYear(), utcDate.getUTCMonth(), utcDate.getUTCDate()));
  return new Date(localDate.getTime() - zoneOffsetAt(localDate, timeZone));
}
function zoneOffsetAt(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day),
    Number(values.hour), Number(values.minute), Number(values.second));
  return asUtc - date.getTime();
}
