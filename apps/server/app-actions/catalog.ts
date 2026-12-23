import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { AppActionListing, AppListing } from "../../../packages/shared/connected-apps.ts";
import { SERVER_ROOT } from "../proxy-paths.ts";
import type { AppSignInSpec } from "./contract.ts";

/** One file of an app's package: where it is unpacked inside the package's folder, and the hash npm has for it. */
export interface CatalogFile { path: string; url: string; integrity: string }

export interface CatalogApp extends AppListing {
  package: string;
  version: string;
  main: string;
  logo: string;
  files: CatalogFile[];
  /** The package's kind of access behind the way "key". */
  key?: "SECRET_TEXT" | "CUSTOM_AUTH" | "BASIC_AUTH";
  signIn?: Omit<AppSignInSpec, "package">;
  /** What the package expects for the fields nobody is asked for. */
  keyDefaults?: Record<string, unknown>;
  signInDefaults?: Record<string, unknown>;
}

export interface Catalog { apps: CatalogApp[]; actions: Record<string, AppActionListing[]> }

const read = (name: string): unknown => JSON.parse(readFileSync(join(process.env.DUSK_APP_CATALOG_DIR ?? join(SERVER_ROOT, "app-actions", "catalog"), name), "utf8"));

let kept: Catalog | null = null;
export function builtInCatalog(): Catalog {
  kept ??= { apps: read("apps.json") as CatalogApp[], actions: read("actions.json") as Catalog["actions"] };
  return kept;
}
