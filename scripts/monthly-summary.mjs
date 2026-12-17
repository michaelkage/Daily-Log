import { getFile, getTree, putFile } from "./lib/github.mjs";
import { getConfig } from "./lib/config.mjs";

const config = getConfig();
const now = new Date();
const local = new Intl.DateTimeFormat("en-CA", { timeZone: config.timezone, year: "numeric", month: "2-digit" }).formatToParts(now);
const values = Object.fromEntries(local.map((part) => [part.type, part.value]));
const current = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, 1));
current.setUTCMonth(current.getUTCMonth() - 1);
const year = current.getUTCFullYear();
const month = String(current.getUTCMonth() + 1).padStart(2, "0");
const label = year + "-" + month;
const start = label + "-01";
const endDate = new Date(Date.UTC(year, current.getUTCMonth() + 1, 0));
const end = endDate.toISOString().slice(0, 10);
const tree = await getTree();
if (tree.truncated) throw new Error("Git tree response was truncated; refusing to publish an incomplete monthly review.");
const paths = (tree.tree ?? []).map((item) => item.path)
  .filter((path) => path.startsWith("logs/" + year + "/" + month + "/") && /\\d{4}-\\d{2}-\\d{2}\\.md$/.test(path))
  .sort();
const entries = await Promise.all(paths.map(async (path) => {
  const file = await getFile(path);
  return file ? { path, content: file.content } : null;
}));
const snapshots = await Promise.all(paths.map(async (path) => {
  const date = path.match(/(\\d{4}-\\d{2}-\\d{2})\\.md$/)?.[1];
  if (!date) return null;
  const snapshot = await getFile("data/activity/" + year + "/" + month + "/" + date + ".json");
  if (!snapshot) return null;
  try { return JSON.parse(snapshot.content); } catch { return null; }
}));
const events = snapshots.filter(Boolean).flatMap((item) => Array.isArray(item.events) ? item.events : []);
const counts = Object.fromEntries(["commit", "pull_request", "issue", "release"].map((type) => [type, events.filter((event) => event.type === type).length]));
const repositories = [...new Set(events.map((event) => event.repository))].sort();
const highlights = entries.filter(Boolean).map(({ path, content }) => {
  const date = path.match(/(\\d{4}-\\d{2}-\\d{2})\\.md$/)[1];
  const match = content.match(/^###? (?:Shipped|Highlight)[^\\n]*\\n+([\\s\\S]*?)(?=^###? |^---|$)/im);
  const line = match?.[1]?.split("\\n").map((value) => value.replace(/^\\s*[-*]\\s*/, "").trim()).find(Boolean);
  return line ? "- " + date + ": " + line.slice(0, 220) : null;
}).filter(Boolean);
const content = [
  "# Monthly Engineering Review — " + label,
  "",
  "**Period:** " + start + " to " + end + " (" + config.timezone + ")",
  "",
  "## Activity totals",
  "",
  "| Metric | Count |",
  "|---|---:|",
  ...Object.entries(counts).map(([type, count]) => "| " + type.replaceAll("_", " ") + " | " + count + " |"),
  "| Daily entries | " + entries.filter(Boolean).length + " |",
  "| Active repositories | " + repositories.length + " |",
  "",
  "## Active repositories",
  "",
  repositories.length ? repositories.map((name) => "- [" + name + "](https://github.com/" + name + ")").join("\\n") : "_No repository activity was captured._",
  "",
  "## Daily highlights",
  "",
  highlights.length ? highlights.join("\\n") : "_No manual highlights were recorded._",
  "",
  "## Source archive",
  "",
  "[Browse monthly daily entries](../logs/" + year + "/" + month + "/)",
  "",
].join("\\n");
const path = "monthly/" + label + ".md";
const existing = await getFile(path);
await putFile(path, content, "docs(monthly): publish " + label + " engineering review", existing?.sha);
console.log("Published " + path + " from " + entries.filter(Boolean).length + " daily entries and " + events.length + " structured events.");
