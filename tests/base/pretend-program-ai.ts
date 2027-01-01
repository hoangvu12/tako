import { chmodSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { skillsThatClaudeFinds } from "./claude-skills.ts";
import { LimitReached, type PretendAi, type Turn } from "./pretend-ai.ts";
import { PretendClaudeAccounts } from "./pretend-claude-accounts.ts";

interface ToolServer { url: string; headers: Record<string, string> }
interface ToolServers { agents: ToolServer; tako?: ToolServer; browser?: ToolServer; apps?: ToolServer }
interface Heard { type: string; uuid?: string; request_id?: string; request?: { subtype: string; settings?: { fastMode?: true | null } }; response?: { request_id: string; response: { behavior: "allow" | "deny" } }; message?: { content: string | { text?: string }[] } }

const VERSION = "2.1.354 (Claude Code)\n";
const USD_FOR_A_TURN = 1;
const SIGN_IN_PAGE = "https://claude.com/cai/oauth/authorize?code=true&client_id=pretend";
const SERVER_OF: Readonly<Record<string, keyof ToolServers>> = { ask_user: "tako", control: "browser", run_app_action: "apps" };
const NOT_LOGGED_IN = "Not logged in · Please run /login";
const REFUSED_AS_SIGNED_OUT = [
  { type: "assistant", message: { model: "<synthetic>", content: [{ type: "text", text: NOT_LOGGED_IN }] }, error: "authentication_failed", is_api_error_message: true },
  { type: "result", is_error: true, stop_reason: "stop_sequence", terminal_reason: "api_error", result: NOT_LOGGED_IN, total_cost_usd: 0 },
];
const LIMIT_REACHED = "You've hit your session limit";
const refusedAtTheLimit = (until: number) => {
  const rate_limit_info = { status: "rejected", rateLimitType: "five_hour", resetsAt: Math.floor(until / 1000) };
  return [
    { type: "rate_limit_event", rate_limit_info },
    { type: "assistant", message: { model: "<synthetic>", stop_reason: "stop_sequence", content: [{ type: "text", text: LIMIT_REACHED }] }, error: "rate_limit", is_api_error_message: true, api_error: "usage_limit_reached", api_error_params: { rate_limit_info } },
    { type: "result", subtype: "success", is_error: true, stop_reason: "stop_sequence", terminal_reason: "api_error", api_error: "usage_limit_reached", result: LIMIT_REACHED },
  ];
};
const USAGE = { input_tokens: 10, output_tokens: 5 };

const wordAfter = (words: string[], flag: string) => words.includes(flag) ? words[words.indexOf(flag) + 1] : undefined;

class TurnInTheProgram implements Turn {
  static #made = 0;
  readonly signedInAs: string;
  readonly isInFastMode: boolean;
  readonly #says: (frame: Record<string, unknown>) => void;
  readonly #tools: ToolServers;
  readonly #ai: PretendAi;
  readonly #programEnds: AbortSignal;
  readonly #askedFor: Map<string, (isAllowed: boolean) => void>;
  readonly heard: string;
  readonly knows: string;
  readonly worksIn: string;

  constructor(says: (frame: Record<string, unknown>) => void, tools: ToolServers, ai: PretendAi, programEnds: AbortSignal, signedInAs: string, isInFastMode: boolean, heard: string, knows: string, worksIn: string, askedFor: Map<string, (isAllowed: boolean) => void>) {
    this.worksIn = worksIn;
    this.#askedFor = askedFor;
    this.heard = heard;
    this.knows = knows;
    this.#ai = ai;
    this.signedInAs = signedInAs;
    this.isInFastMode = isInFastMode;
    this.#programEnds = programEnds;
    this.#says = says;
    this.#tools = tools;
  }

  async mayRun(command: string): Promise<boolean> {
    return await this.#may("Bash", { command });
  }

  async maySearchTheWeb(query: string): Promise<boolean> {
    return await this.#may("WebSearch", { query });
  }

  async #may(tool_name: string, input: Record<string, unknown>): Promise<boolean> {
    const request_id = `step-${++TurnInTheProgram.#made}`, answer = new Promise<boolean>((resolve) => this.#askedFor.set(request_id, resolve));
    this.#says({ type: "control_request", request_id, request: { subtype: "can_use_tool", tool_name, tool_use_id: request_id, input } });
    return await answer;
  }

  writes(): void {
    throw new Error("the pretend Claude program does not write in pieces yet");
  }

  async uses(tool: string, input: Record<string, unknown>): Promise<string> {
    const id = `toolu-${++TurnInTheProgram.#made}`, server = SERVER_OF[tool] ?? "agents";
    this.#says({ type: "assistant", message: { content: [{ type: "tool_use", id, name: `mcp__${server}__${tool}`, input }] } });
    const result = await this.#ai.waitsFor(tool, this.#asks<{ isError?: boolean; content: { text: string }[] }>(server, "tools/call", { name: tool, arguments: input }));
    this.#ai.everythingGiven += JSON.stringify(result);
    this.#says({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: result.isError === true, content: result.content }] } });
    return result.content.map(({ text }) => text).join("\n");
  }

  async says(text: string): Promise<void> {
    const tools = this.#tools.agents ? (await this.#asks<{ tools: { name: string }[] }>("agents", "tools/list", {})).tools : [];
    if (tools.some(({ name }) => name === "send_message")) await this.uses("send_message", { text, end_turn: true });
    else this.#says({ type: "assistant", message: { content: [{ type: "text", text }] } });
  }

  async #asks<Result>(server: keyof ToolServers, method: string, params: Record<string, unknown>): Promise<Result> {
    const at = this.#tools[server];
    if (!at) throw new Error(`Tako gave this turn no ${server} tools`);
    const response = await fetch(at.url, {
      method: "POST",
      signal: this.#programEnds,
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...at.headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return (await response.json() as { result: Result }).result;
  }
}

export class PretendProgramAi {
  readonly accounts = new PretendClaudeAccounts();
  readonly #spentIn = new Map<string, number>();
  readonly #heardIn = new Map<string, string>();
  readonly #ai: PretendAi;
  readonly #door = createServer({ allowHalfOpen: true }, (caller) => void this.#answers(caller).catch((error: Error) => {
    const theServerEndedTheProgram = error === caller.errored;
    if (theServerEndedTheProgram) return;
    this.#ai.refuses(error);
    caller.end();
  }));

  constructor(ai: PretendAi) {
    this.#ai = ai;
  }

  async movesInto(folder: string): Promise<void> {
    await new Promise<void>((resolve) => this.#door.listen(0, "127.0.0.1", resolve));
    this.isCopiedTo(folder);
  }

  isCopiedTo(folder: string, version?: string): void {
    const program = join(folder, "claude");
    if (version) writeFileSync(`${program}.version`, `${version} (Claude Code)`);
    writeFileSync(`${program}.port`, String((this.#door.address() as AddressInfo).port));
    copyFileSync(fileURLToPath(new URL("pretend-claude.mjs", import.meta.url)), program);
    chmodSync(program, 0o755);
  }

  closes(): void {
    this.#door.close();
  }

  async #answers(caller: Socket): Promise<void> {
    caller.on("error", () => {});
    caller.on("data", (piece: Buffer) => { this.#ai.everythingGiven += piece.toString(); });
    const lines = createInterface({ input: caller })[Symbol.asyncIterator]();
    const started = await lines.next();
    const endedAtOnce = started.done;
    if (endedAtOnce) return void caller.end();
    const { words, folder, startedIn, lastLine } = JSON.parse(started.value) as { words: string[]; folder: string; startedIn: string; lastLine: string };
    if (words[0] === "--version") caller.end(VERSION);
    else if (words[0] === "auth" && words[1] === "status") caller.end(JSON.stringify({ loggedIn: this.accounts.isSignedIn(folder), authMethod: "claude.ai", apiProvider: "firstParty" }));
    else if (words[0] === "auth" && words[1] === "login") {
      caller.write(`Open this page to sign in: ${SIGN_IN_PAGE}\n`);
      const { value: code } = await lines.next();
      caller.end(this.accounts.takesTheCode(folder, code) ? "Login successful\n" : "Invalid authorization code\n");
    }
    else if (words[0] === "auth" && words[1] === "logout") {
      this.accounts.signsOut(folder);
      caller.end("{}");
    }
    else if (wordAfter(words, "--output-format") === "stream-json") await this.#talks(words, folder, startedIn, lines, caller);
    else if (wordAfter(words, "--output-format") === "json") await this.#writesOnce(wordAfter(words, "--system-prompt"), lines, lastLine, caller);
    else throw new Error(`it was started in a way it does not know: ${words.join(" ").slice(0, 400)}`);
  }

  async #writesOnce(instructions: string | undefined, lines: AsyncIterable<string>, lastLine: string, caller: Socket): Promise<void> {
    const heard: string[] = [];
    for await (const line of lines) heard.push(line);
    const wasStoppedBeforeItReadAll = heard.pop() !== lastLine;
    if (wasStoppedBeforeItReadAll) return void caller.end();
    const prompt = [...(instructions ? [instructions] : []), ...heard].join("\n");
    caller.end(JSON.stringify({ type: "result", is_error: false, result: await this.#ai.answerToSideRequest(prompt), usage: USAGE, total_cost_usd: 0 }));
  }

  async #talks(words: string[], folder: string, startedIn: string, lines: AsyncIterable<string>, caller: Socket): Promise<void> {
    const model = wordAfter(words, "--model"), config = wordAfter(words, "--mcp-config");
    const tools = config && (JSON.parse(readFileSync(config, "utf8")) as { mcpServers: ToolServers }).mcpServers;
    const session = wordAfter(words, "--session-id") ?? wordAfter(words, "--resume")!;
    const says = (frame: Record<string, unknown>) => { caller.write(`${JSON.stringify({ session_id: session, ...frame })}\n`); };
    const goesWrong = Promise.withResolvers<never>(), unread: Heard[] = [], program = new AbortController(), askedFor = new Map<string, (isAllowed: boolean) => void>();
    let work = Promise.resolve(), isInFastMode = false;
    const account = await this.accounts.startsIn(folder);
    const listens = async () => {
      for await (const line of lines) {
        const heard = JSON.parse(line) as Heard;
        if (heard.type === "control_request") {
          const response = heard.request!.subtype === "initialize" ? { models: this.#ai.models.map((value) => ({ value, displayName: value, supportsFastMode: true })) } : {};
          if (heard.request!.subtype === "apply_flag_settings") isInFastMode = heard.request!.settings?.fastMode === true;
          says({ type: "control_response", response: { subtype: "success", request_id: heard.request_id, response } });
        } else if (heard.type === "control_response") {
          askedFor.get(heard.response!.request_id)!(heard.response!.response.behavior === "allow");
        } else if (heard.type === "user" && model && tools) {
          unread.push(heard);
          work = work.then(async () => {
            if (unread.length === 0) return;
            if (!this.accounts.isSignedIn(folder)) {
              unread.length = 0;
              for (const frame of REFUSED_AS_SIGNED_OUT) says(frame);
              return;
            }
            const limit = await this.#takesTurn(model, { tools: wordAfter(words, "--tools")?.split(",") ?? [], permissionMode: wordAfter(words, "--permission-mode")! }, unread, says, (said) => {
              const heard = `${this.#heardIn.get(session) ?? ""}\n${said}`;
              this.#heardIn.set(session, heard);
              return new TurnInTheProgram(says, tools, this.#ai, program.signal, account, isInFastMode, said, `${heard}\n${skillsThatClaudeFinds(words, startedIn)}`, startedIn, askedFor);
            });
            if (limit) {
              for (const frame of refusedAtTheLimit(limit.until)) says(frame);
              return;
            }
            const spentInTheSession = (this.#spentIn.get(session) ?? 0) + USD_FOR_A_TURN;
            this.#spentIn.set(session, spentInTheSession);
            says({ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", total_cost_usd: spentInTheSession, usage: USAGE });
          });
          work.catch(goesWrong.reject);
        } else if (heard.type !== "control_cancel_request") throw new Error(`it heard a line it does not know: ${line.slice(0, 400)}`);
      }
    };
    await Promise.race([listens(), goesWrong.promise]).finally(() => program.abort());
    caller.end();
  }

  async #takesTurn(model: string, started: { tools: string[]; permissionMode: string }, unread: Heard[], says: (frame: Record<string, unknown>) => void, begins: (said: string) => TurnInTheProgram): Promise<LimitReached | undefined> {
    says({ type: "system", subtype: "init", model, ...started });
    for (let heard = unread.shift(); heard; heard = unread.shift()) {
      const { uuid, message } = heard, content = message!.content;
      if (uuid) says({ type: "user", isReplay: true, uuid, message });
      const said = typeof content === "string" ? content : content.map(({ text = "" }) => text).join("\n");
      const turn = begins(said);
      const answer = await this.#ai.answerTo(model, said)(turn).catch((error: Error) => error);
      if (answer instanceof LimitReached) return answer;
      if (answer instanceof Error) throw answer;
      await turn.says(answer);
    }
  }
}
