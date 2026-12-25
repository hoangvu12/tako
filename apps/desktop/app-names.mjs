const join = (...parts) => globalThis.process.getBuiltinModule("node:path").join(...parts);

export const SERVER_LEASE_NAME = "tako-server.lease";
export const SERVER_CHILD_DIR = ".tako-server-child";

export const SEAL_LABELS = Object.freeze({
  phoneCredential: "tako-phone-credential-v1",
  phoneCredentialInfo: "tako phone credential v1",
  cardSecret: "tako-card-secret-v1",
  sealKey: "tako-seal-key-v1",
  sealedValue: "tako-sealed-value-v1",
  workspaceComputer: "tako:workspace-computer:",
});

export const DOCKER_NAMES = Object.freeze({
  label: (name) => `com.tako.${name}`,
  computerContainer: "tako-computer",
  vpsPrefix: "tako-vps",
  desktopNetwork: "tako-desktops",
});

export const MDNS_HOST_PREFIX = "tako-";

export const defaultDataDir = (home) => join(home, ".tako");
export const dataDirFor = (configured, home) => configured || defaultDataDir(home);
export const defaultCompanionDir = (home) => join(home, ".tako-companion");

export const devAppName = (name) => `${name} dev`;

export const hasTokenPrefix = (value, kind) => typeof value === "string" && value.startsWith(`tako_${kind}_`);
