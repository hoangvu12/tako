import type { EffortLevel } from "../../../../packages/shared/wire";
import type { ModelsProblem } from "../../../../packages/shared/models-problem";
import type { ModelVariantOption } from "../../../../packages/shared/runtime-events";
import type { EngineInstall } from "./engine-install";

export interface InstanceInfo {
  instanceId: string;
  driverKind: string;
  displayName: string;
  providerId?: string;
  icon?: import("../../../../packages/shared/provider-icon").ProviderIcon;
  snapshot: {
    state: "available" | "unavailable";
    reason?: string;
    authenticated?: boolean;
    chatgptPlan?: boolean;
    freeFallback?: boolean;
    authenticationUnavailableReason?: string;
    account?: { email?: string; organization?: string; method?: "login" | "api-key" };
    version?: string | null;
    update?: { title: string; message: string; command: string };
    billing?: "metered" | "subscription";
    warning?: { title: string; message: string };
  };
  aiTest?: import("../../../../packages/shared/ai-ranking").AiTestState;
  aiTestError?: string;
  models: { default: string; options: Array<{ id: string; label: string; custom?: boolean; loaded?: boolean; provider?: string; variants?: ModelVariantOption[]; effortLevels?: readonly EffortLevel[]; orgBlocked?: true; fastMode?: true; fastModeCost?: "usage-credits" | "plan-faster" }> };
  quickCheckModel?: string;
  capabilities?: {
    computerMcp?: boolean;
    agentsMcp?: boolean;
    appsMcp?: boolean;
    emailMcp?: boolean;
    browserMcp?: boolean;
    images?: boolean;
    effortLevels?: readonly EffortLevel[];
    effortByModel?: boolean;
    modelVariants?: boolean;
    queueing?: boolean;
    localComputerMcp?: boolean;
    cancelActiveTool?: boolean;
    backgroundText?: boolean;
    permissionCheck?: boolean;
    runsStepsWithoutAsking?: boolean;
  };
  access?: "subscription" | "custom" | "api";
  authentication?: { method: "device-code" | "paste-code" | "browser" | "browser-pkce"; signOut?: boolean };
  install?: EngineInstall;
  cli?: string;
  cliDefault?: string;
  cliCandidates?: string[];
  claudeAccount?: { configDir: string; signInCommand: string; signInShell: "powershell" | "sh"; isDefault: boolean };
  freeUpSpace?: boolean; replyWaitMinutes?: number; modelsUnconfirmed?: true;
  modelsProblem?: ModelsProblem;
  addedConnection?: { key: "saved" | "none" };
  found?: true;
  unknownDriver?: true;
}
