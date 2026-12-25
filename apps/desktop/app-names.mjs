const join = (...parts) => globalThis.process.getBuiltinModule("node:path").join(...parts);

export const SERVER_LEASE_NAME = "duskbot-server.lease";
export const SERVER_CHILD_DIR = ".duskbot-server-child";

/** Sealing labels both ends must share: the phone apps and a linked server hold their own copy. */
export const SEAL_LABELS = Object.freeze({
  phoneCredential: "duskbot-phone-credential-v1",
  phoneCredentialInfo: "duskbot phone credential v1",
  cardSecret: "duskbot-card-secret-v1",
  sealKey: "duskbot-seal-key-v1",
  sealedValue: "duskbot-sealed-value-v1",
  workspaceComputer: "duskbot:workspace-computer:",
});

export const DOCKER_NAMES = Object.freeze({
  label: (name) => `com.duskbot.${name}`,
  computerContainer: "duskbot-computer",
  vpsPrefix: "duskbot-vps",
  desktopNetwork: "duskbot-desktops",
});

export const MDNS_HOST_PREFIX = "duskbot-";

export const defaultDataDir = (home) => join(home, ".duskbot");
export const dataDirFor = (configured, home) => configured || defaultDataDir(home);
export const defaultCompanionDir = (home) => join(home, ".duskbot-companion");

/** Its own keychain key on macOS: a key a development build made has the packaged app ask for the login password. */
export const devAppName = (name) => `${name} dev`;

export const hasTokenPrefix = (value, kind) => typeof value === "string" && value.startsWith(`dusk_${kind}_`);
