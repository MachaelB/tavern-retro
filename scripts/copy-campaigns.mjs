// Copies campaigns/*.json into the build output and writes an index the app uses
// to list available campaigns. Run after `parcel build`.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const outDir = join(process.argv[2] ?? "dist", "campaigns");
mkdirSync(outDir, { recursive: true });

const index = [];
for (const file of readdirSync("campaigns").filter((f) => f.endsWith(".json")).sort()) {
  const raw = readFileSync(join("campaigns", file), "utf8");
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    console.error(`✗ campaigns/${file} is not valid JSON: ${err.message}`);
    process.exit(1);
  }
  writeFileSync(join(outDir, file), raw);
  const id = file.replace(/\.json$/, "");
  // encrypted campaigns: don't leak the title or team into the public index
  if (data.encrypted) index.push({ id, title: `🔒 ${id}`, team: "" });
  else index.push({ id, title: data.title ?? file, team: data.team ?? "" });
}
writeFileSync(join(outDir, "index.json"), JSON.stringify(index, null, 2));
console.log(`✓ ${index.length} campaign(s) copied`);
