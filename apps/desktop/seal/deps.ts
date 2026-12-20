// what cloud-seal.mjs needs from the app's typescript: the packaged app ships no .ts and no node_modules, so
// scripts/bundle-cloud-seal.mjs bundles this into apps/desktop/seal/deps.bundle.mjs for it
export { sealValues } from "../../web/src/lib/card-seal.ts";
export { configSecrets } from "../../../packages/shared/saved-secrets.ts";
export { loginSealTarget, normalizeLoginHost } from "../../../packages/shared/logins.ts";
