import { it } from "vite-plus/test";
import { verifyWorkspaceBackup } from "../../scripts/verify-workspace-backup.ts";

it("restores an encrypted workspace through the real server and continues its original chat", async () => {
  const result = await verifyWorkspaceBackup();
  console.info(JSON.stringify(result));
}, 150_000);
