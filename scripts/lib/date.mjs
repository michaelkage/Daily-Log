const TIME_ZONE = "Africa/Lagos";

export function getNigeriaDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

export function getNigeriaDayWindow(now = new Date()) {
  const date = getNigeriaDate(now);
  const [year, month, day] = date.split("-").map(Number);
  // Nigeria uses UTC+1 year-round. Convert local midnight to its UTC instant.
  const since = new Date(Date.UTC(year, month - 1, day) - 60 * 60 * 1000);
  return { date, since, until: new Date(now) };
}
