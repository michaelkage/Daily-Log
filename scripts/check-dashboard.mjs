import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve("docs");
const htmlFiles = await collectHtmlFiles(root);
let checked = 0;

for (const file of htmlFiles) {
  const source = await readFile(file, "utf8");
  const scripts = source.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi);
  let index = 0;
  for (const match of scripts) {
    index += 1;
    if (/\\bsrc\\s*=/.test(match[1]) || !match[2].trim()) continue;
    new vm.Script(match[2], { filename: path.relative(process.cwd(), file) + "#inline-" + index });
    checked += 1;
  }
}

console.log(`Validated ${checked} inline dashboard scripts across ${htmlFiles.length} HTML pages.`);

async function collectHtmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectHtmlFiles(target));
    else if (entry.isFile() && entry.name.endsWith(".html")) files.push(target);
  }
  return files.sort();
}
