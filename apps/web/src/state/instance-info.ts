import type { EffortLevel } from "../../../../packages/shared/wire";
import type { ModelsProblem } from "../../../../packages/shared/models-problem";
import type { ModelVariantOption } from "../../../../packages/shared/runtime-events";
import type { EngineInstall } from "./engine-install";

export interface InstanceInfo {
  instanceId: string;
  driverKind: string;
  displayName: string;
  /** The provider a saved API key connection belongs to (minimax, groq...), named by the server. */
  providerId?: string;
  icon?: import("../../../../packages/shared/provider-icon").ProviderIcon;
  snapshot: {
    state: "available" | "unavailable";
    reason?: string;
    authenticated?: boolean;
    chatgptPlan?: boolean;
    /** Ready only through OpenCode's free no-login models: a backup, never "an AI already works". */
    freeFallback?: boolean;
    authenticationUnavailableReason?: string;
    account?: { email?: string; organization?: string; method?: "login" | "api-key" };
    version?: string | null;
    update?: { title: string; message: string; command: string };
    billing?: "metered" | "subscription";
    warning?: { title: string; message: string };
  };
  /** What one tiny test message through this AI showed, for its current sign-in; absent until one is sent. */
  aiTest?: import("../../../../packages/shared/ai-ranking").AiTestState;
  /** Why it didn't answer, in plain words, when it said (signed out, a used-up limit…). */
  aiTestError?: string;
  models: { default: string; options: Array<{ id: string; label: string; custom?: boolean; loaded?: boolean; provider?: string; variants?: ModelVariantOption[]; effortLevels?: readonly EffortLevel[]; orgBlocked?: true }> };
  /** The model the second AI runs on when this account checks a step; absent when the account cannot check. */
  quickCheckModel?: string;
  capabilities?: {
    computerMcp?: boolean;
    agentsMcp?: boolean;
    appsMcp?: boolean;
    emailMcp?: boolean;
    browserMcp?: boolean;
    images?: boolean;
    effortLevels?: readonly EffortLevel[];
    /** only a model listing its own `effortLevels` takes a level */
    effortByModel?: boolean;
    modelVariants?: boolean;
    queueing?: boolean;
    localComputerMcp?: boolean;
    cancelActiveTool?: boolean;
    backgroundText?: boolean;
    permissionCheck?: boolean;
    /** The installed AI runs commands or changes files without asking Tako first, whatever the mode. */
    stepsUnasked?: boolean;
  };
  access?: "subscription" | "custom" | "api";
  authentication?: { method: "device-code" | "paste-code" | "browser" | "browser-pkce"; signOut?: boolean };
  install?: EngineInstall;
  cli?: string;
  cliDefault?: string;
  cliCandidates?: string[];
  claudeAccount?: { configDir: string; signInCommand: string; signInShell: "powershell" | "sh"; isDefault: boolean };
  freeUpSpace?: boolean; replyWaitMinutes?: number; modelsUnconfirmed?: true;
  /** Why its model list didn't load, while it lists none: it still shows in the pickers with that reason. */
  modelsProblem?: ModelsProblem;
  addedConnection?: { key: "saved" | "none" };
  /** Found on this computer, never chosen: listed, never used on its own until the person says so. */
  found?: true;
  /** Its saved driver is one this build doesn't have (a typo, or a config from another version): kept, never usable here. */
  unknownDriver?: true;
}
