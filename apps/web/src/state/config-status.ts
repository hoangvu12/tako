import type { EffortLevel } from "../../../../packages/shared/wire";
import type { OnboardingStatus } from "@/lib/onboarding";
import type { ModelSelection } from "./store";

/** Security: the key itself never comes back, only its last four characters, and only to admins. */
export interface SavedKey { configured: boolean; last4?: string }

export type NestedKeyName = "ttsKey" | "fishAudioKey" | "geminiTtsKey" | "deepgramKey" | "cartesiaKey" | "assemblyAiKey" | "sarvamKey" | "sonioxKey" | "ownServerKey";

export interface ConfigStatus {
  configFile?: { file: string; reason: string; lastGood: boolean } | null;
  references?: { files: boolean };
  xai?: SavedKey;
  mistral?: SavedKey;
  cerebras?: SavedKey;
  groq?: SavedKey;
  greenference?: SavedKey;
  deepseek?: SavedKey;
  meta?: SavedKey;
  treg?: SavedKey;
  anthropic?: SavedKey & { everyClaudeBot?: boolean };
  openai?: SavedKey;
  openrouter?: SavedKey;
  openaiCompat?: SavedKey & { url?: string };
  box: SavedKey & { included?: boolean };
  vps: {
    configured: boolean;
    anyBot?: boolean;
    sshAlias: string;
    mode?: "shared" | "per-bot";
    autoStart?: boolean;
    independentScreens?: boolean;
    maxScreens?: number;
    idleTimeoutMinutes?: 0 | 5 | 10 | 30;
    workspaceShared?: boolean;
  };
  mcp?: { callTimeoutMinutes: number };
  newBots?: { effort?: EffortLevel };
  defaultModelSelection?: ModelSelection;
  threads?: { maxConcurrentPerBot: number; eventLogMaxBytes?: number; eventLogRetentionDays?: number };
  worktrees?: import("../../../../packages/shared/worktree-clearing").WorktreeSettings;
  automaticRecovery?: { enabled: boolean; backup?: ModelSelection };
  opencodeGo?: SavedKey & { providerKeys?: string[] };
  tts?: {
    configured: boolean;
    ready: boolean;
    voice: string;
    provider?: "elevenlabs" | "fish" | "system" | "chatterbox" | "xai" | "gemini" | "openai" | "deepgram" | "cartesia";
    baseUrl?: string;
    model?: string;
    fishModel?: "s2.1-pro" | "s2.1-pro-free";
    standIn?: "system";
    listen?: { ready: boolean; provider?: string };
  };
  voice?: import("../../../../packages/shared/voice-services").VoiceSettings;
  savedKeys?: Partial<Record<NestedKeyName, SavedKey>>;
  apiKeys?: import("../../../../packages/shared/api-keys").ApiKeysStatus;
  profile?: { name: string; email: string; aboutMe?: string; avatarUrl?: string; accountName?: string };
  checkIn?: import("../../../../packages/shared/check-in").CheckInStatus;
  mainBotId?: string | null;
  language?: string;
  talkingStyle?: import("../../../../packages/shared/talking-style").TalkingStyle;
  voiceInput?: import("../../../../packages/shared/voice-input-sync").SyncedVoiceInput | null;
  permissions?: import("../../../../packages/shared/permissions").PermissionSettings;
  features?: { skillAuthoring: boolean; showToolCalls?: boolean; advancedMode?: boolean; browser?: boolean; acpPlanLines?: boolean; threadSteps?: boolean; oneControlTool?: boolean; advancedSteps?: boolean; replySources?: boolean; advancedStopStep?: boolean; advancedStopInComposer?: boolean; advancedTrace?: boolean; advancedModelName?: boolean; advancedTurnUsage?: boolean; advancedTurnTiming?: boolean; llmThreadTitles?: boolean; quickUpdates?: boolean; compactIdleChats?: boolean; };
  onboarding?: OnboardingStatus;
  browserEngine?: BrowserEngineSummary;
  browserProfiles?: BrowserProfile[];
}

export interface BrowserEngineSummary {
  kind: "engine" | "unavailable";
  reason?: string;
  installable?: boolean;
  offered?: boolean;
  version?: string;
  chrome?: string;
  installing?: boolean;
  installError?: string;
  serverSites?: boolean;
}

export interface BrowserProfile {
  id: string;
  name: string;
  partitionId?: string;
}

export function configStatusFromFrame(frame: ConfigStatus): ConfigStatus {
  return {
    xai: frame.xai,
    mistral: frame.mistral,
    cerebras: frame.cerebras,
    groq: frame.groq, greenference: frame.greenference, deepseek: frame.deepseek,
    meta: frame.meta, treg: frame.treg,
    anthropic: frame.anthropic,
    openai: frame.openai,
    openrouter: frame.openrouter,
    openaiCompat: frame.openaiCompat,
    box: frame.box,
    vps: frame.vps,
    mcp: frame.mcp,
    threads: frame.threads,
    worktrees: frame.worktrees,
    automaticRecovery: frame.automaticRecovery,
    opencodeGo: frame.opencodeGo,
    tts: frame.tts,
    voice: frame.voice, savedKeys: frame.savedKeys, apiKeys: frame.apiKeys,
    profile: frame.profile,
    language: frame.language,
    checkIn: frame.checkIn,
    mainBotId: frame.mainBotId,
    talkingStyle: frame.talkingStyle, voiceInput: frame.voiceInput, newBots: frame.newBots,
    permissions: frame.permissions,
    features: frame.features,
    onboarding: frame.onboarding,
    browserEngine: frame.browserEngine,
    browserProfiles: frame.browserProfiles,
    references: frame.references,
    defaultModelSelection: frame.defaultModelSelection,
    ...(frame.configFile ? { configFile: frame.configFile } : {}),
  } satisfies Record<Exclude<keyof ConfigStatus, "configFile">, unknown>;
}
