import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import type { ConfigStatus } from "../store";
import { sendTo } from "./changes";

interface NotesFileFound { name: string; modifiedAt: number; text: string }
interface RoutineThere { botId?: string; name?: string; prompt?: string }

const WITHIN_MS = 10_000;
const ofBot = (botId: string, what: string) => `/api/bots/${encodeURIComponent(botId)}/${what}`;
const listNow = <Item>(path: string, key: string): Promise<Item[]> =>
  apiOf(THIS_DEVICE)<Record<string, Item[] | undefined>>(path).then((answer) => answer[key] ?? [], () => []);

export const notesInDownloadsNow = (since: number): Promise<{ files?: NotesFileFound[] }> => apiOf(THIS_DEVICE)(`/api/setup-import/notes?since=${since}`, { timeoutMs: WITHIN_MS });
export const routinesNow = (): Promise<RoutineThere[]> => listNow("/api/routines", "routines");
export const skillsNow = (botId: string): Promise<{ name: string; description?: string }[]> => listNow(ofBot(botId, "skills"), "skills");
export const toolServersNow = (): Promise<{ name: string }[]> => listNow("/api/mcp/servers", "servers");

export const writeAboutMe = (aboutMe: string): Promise<ConfigStatus> => apiOf(THIS_DEVICE)("/api/config", { method: "PUT", body: JSON.stringify({ profile: { aboutMe } }), timeoutMs: WITHIN_MS });
export const addNotesToMemory = (botId: string, path: string, text: string): Promise<{ added: number }> => sendTo(THIS_DEVICE, { path: ofBot(botId, "library/notes"), method: "POST", body: { path, text } });
export const addPausedRoutine = (routine: { botId: string; name: string; prompt: string; schedule: object }): Promise<void> => sendTo(THIS_DEVICE, { path: "/api/routines", method: "POST", body: { ...routine, enabled: false } });
export const addSwitchedOffSkill = (botId: string, skill: { name: string; description: string; text: string; source: string }): Promise<void> => sendTo(THIS_DEVICE, { path: ofBot(botId, "skill-template"), method: "POST", body: { ...skill, enabled: false } });
