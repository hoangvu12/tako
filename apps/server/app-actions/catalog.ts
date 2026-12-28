import { join } from "node:path";

import type { AppActionListing, AppEventListing, AppListing } from "../../../packages/shared/connected-apps.ts";
import { dataFileText } from "../packed-file.ts";
import { SERVER_ROOT } from "../proxy-paths.ts";
import type { AppSignInSpec } from "./contract.ts";

export interface CatalogFile { unpackInto: string; url: string; integrity: string }

export interface CatalogApp extends AppListing {
  package: string;
  version: string;
  main: string;
  files: CatalogFile[];
  keyAuthType?: "SECRET_TEXT" | "CUSTOM_AUTH" | "BASIC_AUTH";
  signIn?: Omit<AppSignInSpec, "package"> & { clientId: string };
  keyDefaults?: Record<string, unknown>;
  signInDefaults?: Record<string, unknown>;
}

export interface Catalog { apps: CatalogApp[]; actions: Record<string, AppActionListing[]>; events: Record<string, AppEventListing[]> }

const read = (name: string): unknown => JSON.parse(dataFileText(join(process.env.TAKO_APP_CATALOG_DIR ?? join(SERVER_ROOT, "app-actions", "catalog"), name)));

let kept: Catalog | null = null;
export function builtInCatalog(): Catalog {
  kept ??= { apps: read("apps.json") as CatalogApp[], actions: read("actions.json") as Catalog["actions"], events: read("events.json") as Catalog["events"] };
  return kept;
}
