import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PretendAi } from "./pretend-ai.ts";
import { PretendEngine, type Session, type Started, type Words } from "./pretend-engine.ts";
import { ToolServers, type ToolServer } from "./tool-servers.ts";
import { TwoWayTalk } from "./two-way-talk.ts";

const CHOICES = [{ choiceId: "yes", label: "Yes", decision: "approved", scope: "once" }, { choiceId: "no", label: "No", decision: "denied", scope: "once" }];

export class PretendMuseCode extends PretendEngine {
  readonly program = "muse";
  readonly chosen = { id: "museCode" };
  readonly #foldersOf = new Map<string, string>();

  override async movesInto(programs: string, home: string, ai: PretendAi): Promise<void> {
    const settings = join(home, ".config", "muse");
    mkdirSync(settings, { recursive: true });
    writeFileSync(join(settings, "auth.json"), "{}");
    await super.movesInto(programs, home, ai);
  }

  protected saysAtOnce(words: string[]): string | undefined {
    return words[0] === "serve" ? undefined : "1.4.9\n";
  }

  protected async talks({ ends }: Started, hears: AsyncIterable<Words>, says: (words: Words) => void): Promise<void> {
    const talk = new TwoWayTalk(says), sessions = new Map<string, Session>(), asked = new Map<string, (isAllowed: boolean) => void>();
    const opens = (id: string, model: string, config?: { mcpServers?: Record<string, ToolServer> }) => {
      sessions.set(id, { id, programEnds: ends, model, worksIn: this.#foldersOf.get(id)!, tools: new ToolServers(Object.values(config?.mcpServers ?? {}), ends) });
      return { session: { sessionId: id, modelId: model, workspaceRoot: this.#foldersOf.get(id) } };
    };
    await talk.answers(hears, {
      initialize: () => ({ schema: { fingerprint: "sha256:pretend" }, grantedCapabilities: ["sessionMcp"] }),
      "model/list": () => ({ models: this.ai.models.map((modelId, index) => ({ modelId, isDefault: index === 0 })) }),
      "session/read": ({ sessionId }) => ({ session: { workspaceRoot: this.#foldersOf.get(sessionId) } }),
      "session/start": ({ commandId, workspaceRoot, modelId, config }) => {
        const id = randomUUID();
        this.opensSession(id);
        this.#foldersOf.set(id, workspaceRoot);
        return { commandId, ...opens(id, modelId, config) };
      },
      "session/resume": ({ commandId, sessionId, config }) => ({ commandId, ...opens(sessionId, this.ai.models[0]!, config) }),
      "session/setApprovalMode": ({ commandId }) => ({ commandId }),
      "session/setModel": ({ commandId, sessionId, model }) => {
        sessions.get(sessionId)!.model = model.modelId;
        return { commandId };
      },
      "turn/interrupt": ({ commandId, sessionId }) => {
        this.isStopped(sessionId);
        return { commandId };
      },
      "approval/decide": ({ commandId, approvalId, choiceId }) => {
        asked.get(approvalId)!(choiceId === "yes");
        return { commandId };
      },
      "turn/start": ({ commandId: turnId, sessionId, input }) => {
        const said = (input as { text?: string }[]).map(({ text = "" }) => text).join("\n");
        void this.takesTurn(sessions.get(sessionId)!, said, {
          says: (text) => talk.tells("item/completed", { sessionId, item: { itemId: randomUUID(), kind: "agentMessage", status: "completed", turnId, text } }),
          mayRun: async (command) => {
            const approvalId = randomUUID();
            const answer = new Promise<boolean>((resolve) => asked.set(approvalId, resolve));
            talk.tells("approval/requested", { sessionId, turnId, approvalId, currentRequirementId: { approvalId, sourceIndex: 0 }, subject: { command }, availableChoices: CHOICES, toolName: "bash" });
            const isAllowed = await answer;
            talk.tells("approval/resolved", { sessionId, turnId, approvalId, decision: isAllowed ? "approved" : "denied" });
            return isAllowed;
          },
        }).then((ended) => talk.tells("turn/completed", { sessionId, turnId, terminal: ended === "stopped" ? "cancelled" : "completed" }), (error: Error) => this.ai.refuses(error));
        return { commandId: turnId };
      },
    });
  }
}
