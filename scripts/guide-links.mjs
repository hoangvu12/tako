import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const DOWNLOAD_LINK = /https:\/\/github\.com\/hoangvu12\/tako\/releases\/(?:latest\/download|download\/v(?:<version>|X\.Y\.Z))\/([A-Za-z](?:<version>|[\w.-])*(?:<version>|\w))/g;

export function deadLinks(guides, uploads, version) {
  return guides.flatMap(({ name, text }) => text.split("\n").flatMap((line, index) =>
    [...line.matchAll(DOWNLOAD_LINK)]
      .filter(([, file]) => !uploads.includes(file.replaceAll(/<version>|X\.Y\.Z/g, version)))
      .map(([link]) => ({ place: `${name}:${index + 1}`, link }))));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, notes, ...listed] = process.argv.slice(2);
  const root = join(import.meta.dirname, "..");
  const docs = readdirSync(join(root, "docs"), { recursive: true }).filter((file) => file.endsWith(".md")).map((file) => join("docs", file));
  const guides = ["README.md", "scripts/build-npm-package.mjs", ...docs].map((name) => ({ name, text: readFileSync(join(root, name), "utf8") }));
  guides.push({ name: "release notes", text: readFileSync(notes, "utf8") });
  const uploadedSeparately = ["latest.json", `Tako-${version}-arm64.dmg`, `Tako-${version}-arm64.zip`];
  const dead = deadLinks(guides, [...listed.map((file) => basename(file)), ...uploadedSeparately], version);
  for (const { place, link } of dead) console.log(`::error::${place} links ${link}, which the release does not upload`);
  if (dead.length) process.exit(1);
  console.log(`every download link in ${guides.length} guides names a file the release uploads`);
}
