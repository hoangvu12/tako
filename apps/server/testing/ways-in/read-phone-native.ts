import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const IOS = fileURLToPath(new URL("../../../../apps/mobile/ios/App/", import.meta.url));
const INTENT = /\b(?:struct|class) (\w+)\s*:[^{]*\b(?:App|LiveActivity|SetValue|OpenURL)Intent\b/g;

export const intentsIn = (swift: string): string[] => [...swift.matchAll(INTENT)].map(([, name]) => `iPhone ${name}`);

export const iPhoneWays = (): string[] => readdirSync(IOS, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".swift") && !/(?:^|\/)(?:Pods|build)\//.test(file.replaceAll("\\", "/")))
  .flatMap((file) => intentsIn(readFileSync(IOS + file, "utf8")));
