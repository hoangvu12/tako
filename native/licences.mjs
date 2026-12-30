import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const partsOf = (texts) => texts.join(`\n\n${"-".repeat(80)}\n\n`);

export function crateLicences({ cargo, crate, target }) {
  const { packages } = JSON.parse(cargo("metadata", "--format-version", "1", "--locked", "--filter-platform", target));
  const inside = new Set(cargo("tree", "--locked", "-p", crate, "--target", target, "-e", "normal", "--prefix", "none", "--format", "{p}")
    .split("\n").map((line) => line.split(" ").slice(0, 2).join(" ")));
  const used = packages.filter(({ name, version }) => inside.has(`${name} v${version}`)).toSorted((a, b) => a.id < b.id ? -1 : 1);
  const usedBy = new Map();
  for (const { name, version, manifest_path: manifest } of used) {
    for (const file of readdirSync(path.dirname(manifest), { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || !/^(licen[cs]e|copying|notice|unlicense)/i.test(file.name)) continue;
      const text = readFileSync(path.join(file.parentPath, file.name), "utf8").replaceAll("\r\n", "\n").trim();
      usedBy.set(text, (usedBy.get(text) ?? new Set()).add(`${name} ${version}`));
    }
  }
  return [
    `It contains the libraries below. The source of each, by name and version, is at https://crates.io/crates/<name>/<version>:\n${used.map(({ name, version, license }) => `${name} ${version}: ${license ?? "see below"}`).join("\n")}`,
    ...[...usedBy].map(([text, names]) => `${[...names].join(", ")}\n\n${text}`),
  ];
}
