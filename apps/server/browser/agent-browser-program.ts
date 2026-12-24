import { browserEngineStatus, browserPartPending, installAgentBrowserBinary, type BrowserEngineStatus } from "../browser-engine.ts";
import { DATA_DIR } from "../config.ts";
import { sealedFixture, throwawayWorkspace } from "../env-path.ts";

const mayFetch = () => process.env.DUSK_BROWSER_AUTO_INSTALL !== "0" && !browserPartPending() && !sealedFixture() && !throwawayWorkspace(DATA_DIR);

let fetching: Promise<unknown> | null = null;

/** agent-browser alone, for a browser that runs already: a computer has it also when its own built-in browser is switched off. */
export async function agentBrowserProgram(): Promise<BrowserEngineStatus> {
  const status = browserEngineStatus();
  if (status.kind === "ready" || !status.installable || !mayFetch()) return status;
  fetching ??= installAgentBrowserBinary({ log: (line) => console.log(line) }).finally(() => { fetching = null; });
  try { await fetching; }
  catch (error) { return { ...status, reason: (error as Error).message }; }
  return browserEngineStatus();
}
