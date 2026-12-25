// Side-effect import that scrubs ambient Tako env before a module snapshots it (scripts/mcp-server.ts reads
// TAKO_URL / TAKO_PORT at evaluation). Import order is the contract: keep it above the module under test.
import { isAmbientTakoKey } from "./tako-env.ts";

for (const key of Object.keys(process.env)) {
  if (isAmbientTakoKey(key)) delete process.env[key];
}
