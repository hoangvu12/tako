import { z } from "zod";

import { VOICE_LANGUAGE_CODES } from "../../../packages/shared/voice-chat.ts";
import { DICTATION_SERVICE_IDS, VOICE_SERVICE_IDS } from "../../../packages/shared/voice-services.ts";
import { HEAR_MODELS } from "../local-voice/models.ts";
import { action, type Action } from "./action.ts";
export const PEOPLE: readonly Action[] = [
  action("notification.list", "GET /api/notifications", "See notifications", {}, { risk: "everyday" }),
  action("inbox", "GET /api/inbox", "Open my inbox", {}, { risk: "everyday" }),
  action("inbox.count", "GET /api/inbox/count", "Count my inbox", {}, { risk: "everyday" }),
  action("inbox.read", "POST /api/inbox/:id/read", "Mark an inbox line read", {}, { risk: "everyday" }),
  action("inbox.done", "POST /api/inbox/:id/done", "Mark news done", {}, { risk: "everyday" }),
  action("needs-you", "GET /api/needs-you", "See what needs me now", {}, { risk: "everyday" }),
  action("today", "GET /api/today", "Read the today report", { since: z.number() }, { risk: "everyday" }),
  action("team-library.catalog", "GET /api/team-library/catalog", "Browse ready-made teams and bots", {}, { risk: "everyday" }),
  action("team-library.team", "GET /api/team-library/teams/:id", "Preview a ready-made team", {}, { risk: "everyday" }),
  action("team.import-library", "POST /api/teams/import", "Add a ready-made team or bot", { mode: z.literal("add"), library: z.string() }, { risk: "everyday", query: ["mode", "library"], writesInstructions: true }),
  action("team-library.github", "POST /api/team-library/github", "Load a team from a GitHub link", { url: z.string() }, { risk: "approval" }),
  action("team-library.grok", "POST /api/team-library/grok", "Preview a Grok Bot from its marketplace link", { url: z.string() }, { risk: "approval" }),
  action("team.import-file", "POST /api/teams/import", "Import a team or bot package file", { mode: z.literal("add"), document: z.unknown() }, { risk: "approval", query: ["mode"], body: "document-field", writesInstructions: true }),
  action("team.scout", "GET /api/teams/scout", "Suggest a team for a project folder", { cwd: z.string() }, { risk: "everyday" }),
  action("team.scout-directory", "GET /api/teams/scout/directory", "List a project folder for team suggestions", { cwd: z.string() }, { risk: "everyday" }),
  action("team.import-project", "POST /api/teams/import", "Create the suggested project team", { mode: z.literal("project"), cwd: z.string(), document: z.unknown() }, { risk: "approval", query: ["mode", "cwd"], body: "document-field", writesInstructions: true }),
  action("team.export", "POST /api/teams/export", "Export the team as a template", { format: z.enum(["manifest", "package"]).optional(), botIds: z.array(z.string()).optional() }, { risk: "everyday" }),
  action("tts.voices", "GET /api/tts/voices", "Search voices", { q: z.string().optional(), current: z.string().optional() }, { risk: "everyday" }),
  action("tts.add-voice", "POST /api/tts/voices/add", "Add a Voice Library voice to My Voices", { publicOwnerId: z.string(), voiceId: z.string(), name: z.string() }, { risk: "approval" }),
  action("config.set-tts-provider", "PUT /api/config", "Choose the voice provider and model", { tts: z.strictObject({ provider: z.string().optional(), model: z.string().optional(), fishModel: z.string().optional(), voice: z.string().optional() }) }, { risk: "everyday" }),
  action("config.set-tts-server", "PUT /api/config", "Set the speech server address", { tts: z.strictObject({ baseUrl: z.string(), model: z.string().optional() }) }, { risk: "approval" }),
  action("tts.prepare", "POST /api/tts/prepare", "Prepare a line to read aloud", { text: z.string(), voiceId: z.string().optional() }, { risk: "everyday" }),
  action("tts.speak", "POST /api/tts/speak", "Read a line aloud", { text: z.string(), voiceId: z.string().optional() }, { risk: "everyday" }),
  action("voice.local-speak", "POST /api/voice/local/speak", "Read a line aloud with the built-in voice", { text: z.string() }, { risk: "everyday" }),
  action("voice.local", "GET /api/voice/local", "See the built-in voice", {}, { risk: "everyday" }),
  action("voice.local-prepare", "POST /api/voice/local/prepare", "Set up the built-in voice", {}, { risk: "everyday" }),
  action("voice.local-cancel", "POST /api/voice/local/cancel", "Stop downloading the built-in voice", {}, { risk: "everyday" }),
  action("voice.local-remove", "DELETE /api/voice/local", "Remove the built-in voice", {}, { risk: "approval" }),
  action("voice.hear", "GET /api/voice/local/hear", "See hearing models", {}, { risk: "everyday" }),
  action("voice.hear-prepare", "POST /api/voice/local/hear/prepare", "Download a hearing model", { model: z.enum(HEAR_MODELS) }, { risk: "everyday" }),
  action("voice.hear-remove", "DELETE /api/voice/local/hear/:model", "Remove a hearing model", {}, { risk: "approval" }),
  action("live.end", "POST /api/voice/call/end", "End a live call", { callId: z.string() }, { risk: "everyday" }),
  action("live.call", "GET /api/voice/call", "See the live call", {}, { risk: "everyday" }),
  action("live.settings", "PATCH /api/voice/settings", "Choose which service calls and dictation use, the language spoken, and how calls behave", {
    callService: z.enum([...VOICE_SERVICE_IDS, "local"]).optional(), dictationService: z.enum(DICTATION_SERVICE_IDS).optional(), language: z.enum(VOICE_LANGUAGE_CODES).optional(),
    readTypedReplies: z.boolean().optional(), idleMinutes: z.number().optional(),
  }, { risk: "everyday" }),
  action("live.services", "GET /api/voice/services", "See the services calls and dictation can use", {}, { risk: "everyday" }),
  action("live.voices", "GET /api/voice/services/:id/voices", "See the voices a call service has", {}, { risk: "everyday" }),
  action("workspace.set-banner", "PUT /api/workspace/banner", "Set the workspace banner picture", { base64: z.string() }, { risk: "approval", body: "base64-field" }),
  action("workspace.remove-banner", "DELETE /api/workspace/banner", "Remove the workspace banner", {}, { risk: "approval" }),
];
