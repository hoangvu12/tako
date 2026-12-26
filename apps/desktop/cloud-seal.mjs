// Security: the other computer takes a password, a 2FA key, a 1Password token or an API key from a remote client only sealed for
// its server process, so a move seals them as the app's pages do: for the key the other computer's identity signed, for one
// purpose and target. No identity is pinned for the other computer, the same trust its pages get.

import { record } from "./cloud-send-parts.mjs";

// the sources when they are there (dev, tests), else the bundle package:prepare made (the packaged app has no .ts)
let loaded = null;
const deps = () => (loaded ??= import("./seal/deps.ts").catch(() => import("./seal/deps.bundle.mjs")));

/**
 * Seals for `session` (`{ call(method, route, body?) }`, answering `{ ok, status, body }`). The key is fetched once;
 * a server that restarted since answers `seal_required` with its new key, and this seals once more for that.
 */
export function cloudSealer(session) {
  let key = null;
  async function sealKey() {
    if (key) return key;
    const answer = await session.call("GET", "/api/seal-key");
    if (!answer.ok || !record(answer.body?.sealKey)) throw new Error("The other computer did not offer a key to seal secrets for.");
    return (key = answer.body.sealKey);
  }
  /** `values` sealed for `purpose` and `target`, sent as `build(sealed)`; none to seal sends `build(null)`. */
  async function send(method, route, purpose, target, values, build) {
    const named = Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === "string" && value !== ""));
    if (!Object.keys(named).length) return session.call(method, route, build(null));
    const { sealValues } = await deps();
    const first = await sealKey();
    const answer = await session.call(method, route, build(await sealValues(named, first, purpose, target)));
    const fresh = answer.body?.sealKey;
    if (answer.ok || !record(fresh) || fresh.keyId === first.keyId) return answer;
    key = fresh;
    return session.call(method, route, build(await sealValues(named, fresh, purpose, target)));
  }
  return {
    async login(login, rest) {
      const { loginSealTarget, normalizeLoginHost } = await deps();
      const target = loginSealTarget(normalizeLoginHost(login.site) ?? String(login.site ?? "").trim(), login.username);
      const secrets = { password: login.password, ...(login.totp ? { totp: login.totp } : {}) };
      return send("POST", "/api/logins", "login.create", target, secrets, (sealed) => ({ site: login.site, username: login.username, ...rest, ...(sealed ? { sealed } : {}) }));
    },
    savedSecret(secret, bots) {
      return send("POST", "/api/saved-secrets", "vault.secret", [String(secret.label).trim().toLowerCase()], { value: secret.value },
        (sealed) => ({ label: secret.label, bots, ...(sealed ? { sealed } : {}) }));
    },
    onePassword(token) {
      return send("POST", "/api/logins/1password", "onepassword.connect", [], { token }, (sealed) => (sealed ? { sealed } : {}));
    },
  };
}
