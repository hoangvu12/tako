import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { createCardSealer, loadSealIdentity, SEAL_IDENTITY_FILE, sealIdentityOf } from "./card-seal.ts";
import { excludedWorkspaceAuthPath } from "./workspace-backup-policy.ts";


describe("the server's identity", () => {
  it("is made once, 0600, kept across starts, and never in a backup", () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-seal-identity-"));
    try {
      const first = loadSealIdentity(dir);
      if (process.platform !== "win32") expect(statSync(join(dir, SEAL_IDENTITY_FILE)).mode & 0o777).toBe(0o600);
      expect(sealIdentityOf(loadSealIdentity(dir))).toBe(sealIdentityOf(first));
      expect(createCardSealer({ identity: loadSealIdentity(dir) }).identity()).toBe(sealIdentityOf(first));
      expect(excludedWorkspaceAuthPath(SEAL_IDENTITY_FILE)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
