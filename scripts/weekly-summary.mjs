import { getFile, getTree, putFile } from "./lib/github.mjs";
import { getNigeriaWeekWindow } from "./lib/date.mjs";

const window = getNigeriaWeekWindow();
const monday = new Date(window.startDate + "T00:00:00Z");
const iso = isoWeek(monday);
const weekPath = "weekly/" + iso.year + "-W" + String(iso.week).padStart(2, "0") + ".md";

const tree = await getTree();
if (tree.truncated) throw new Error("Git tree response was truncated; refusing to generate an incomplete weekly review.");
const paths = (tree.tree ?? []).map((item) => item.path)
  .filter((path) => /^logs\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}\.md$/.test(path))
  .filter((path) => {
    const date = path.match(/(\d{4}-\d{2}-\d{2})\.md$/)[1];
    return date >= window.startDate && date <= window.endDate;
  })
  .sort();
const parts = await Promise.all(paths.map(async (path) => {
  const file = await getFile(path);
  return file ? "## " + path.match(/(\d{4}-\d{2}-\d{2})\.md$/)[1] + "\n\n" + file.content.trim() + "\n" : null;
}));
const weekLabel = iso.year + "-W" + String(iso.week).padStart(2, "0");
const content = "# Weekly Engineering Review — " + weekLabel + "\n\n" +
  "**Period:** " + window.startDate + " to " + window.endDate + " (" + window.timezone + ")\n\n" +
  (parts.filter(Boolean).join("\n---\n\n") || "_No daily entries were found for this week._") + "\n";
const existing = await getFile(weekPath);
await putFile(weekPath, content, "docs(weekly): publish " + weekLabel + " review", existing?.sha);
console.log("Published " + weekPath + " from " + paths.length + " daily entry/entries.");

function isoWeek(date) {
  const thursday = new Date(date);
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  return { year: thursday.getUTCFullYear(), week: 1 + Math.round((thursday - firstThursday) / 604800000) };
}
