import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { releaseManifest } from "../../scripts/release-manifest.ts";

const [dist] = process.argv.slice(2);
const { VERSION, ANDROID_CODE, GITHUB_REPOSITORY, TAKO_RELEASE_SIGNING_KEY } = process.env;
const android = { version: VERSION, code: Number(ANDROID_CODE), url: `https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/Tako-${VERSION}.apk` };
const manifest = releaseManifest(readFileSync(join(dist, "SHA256SUMS"), "utf8"), VERSION, TAKO_RELEASE_SIGNING_KEY, Date.now(), { android });
writeFileSync(join(dist, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
