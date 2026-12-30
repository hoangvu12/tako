import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { buffer, json } from "node:stream/consumers";

export interface LinkRequest { route: string; from?: string; method?: string; path?: string; ended?: true }
export interface Answer { status: number; error: string }
type Matches = (sent: LinkRequest) => boolean;
type Rewrites = (input: any) => object;
interface Rule { matches: Matches; apply: "hold" | { slowMs: number } | { answerInstead: Answer } | { answerAfterwards: Answer } | { sendInstead: Rewrites }; released: Promise<void> }

export interface LinkWire {
  address: string;
  leadTo(server: string): void;
  actAsCurrentRelease(on: boolean): void;
  passed: LinkRequest[];
  open(): number;
  hold(matches: Matches): () => void;
  slowDown(matches: Matches, ms: number): () => void;
  answerInstead(matches: Matches, answer: Answer): () => void;
  replaceAnswer(matches: Matches, answer: Answer): () => void;
  replaceInput(matches: Matches, rewrites: Rewrites): () => void;
  letEverythingThrough(): void;
}

export const appTraffic: Matches = ({ route }) => route.startsWith("app-");

function sentBy(req: IncomingMessage, body: Buffer): LinkRequest {
  const route = (req.url ?? "").split("/").at(-1)!;
  if (route === "app-request") return { route, ...JSON.parse(body.toString("utf8")) as { method: string; path: string } };
  return { route, method: req.headers["x-tako-method"] as string | undefined, path: req.headers["x-tako-path"] as string | undefined };
}

export async function startLinkWire(options: { listenOn: string; server: string; port: number }): Promise<LinkWire & { close(): Promise<void> }> {
  const rules = new Map<Rule, () => void>();
  const passed: LinkRequest[] = [];
  let open = 0;
  let server = options.server;
  let currentRelease = false;
  const add = (matches: Matches, apply: Rule["apply"]) => {
    let release = () => {};
    const rule: Rule = { matches, apply, released: new Promise<void>((resolve) => { release = resolve; }) };
    const letThrough = () => { rules.delete(rule); release(); };
    rules.set(rule, letThrough);
    return letThrough;
  };
  const reply = (res: ServerResponse, { route }: LinkRequest, { status, error }: Answer) => {
    const body = JSON.stringify({ error });
    const type = "application/json";
    if (route !== "app-request") return void res.writeHead(status, { "content-type": type }).end(body);
    res.writeHead(200, { "content-type": type }).end(JSON.stringify({ status, type, body: Buffer.from(body).toString("base64") }));
  };

  const proxy = createServer(async (req, res) => {
    const body = await buffer(req);
    const sent = { ...sentBy(req, body), from: req.socket.remoteAddress };
    passed.push(sent);
    open++;
    res.once("close", () => { open--; sent.ended = true; });
    const rule = [...rules.keys()].find((one) => one.matches(sent));
    if (rule?.apply === "hold") await rule.released;
    const slow = rule && typeof rule.apply === "object" && "slowMs" in rule.apply ? rule.apply.slowMs : 0;
    if (slow) await new Promise((resolve) => setTimeout(resolve, slow));
    if (rule && typeof rule.apply === "object" && "answerInstead" in rule.apply) return reply(res, sent, rule.apply.answerInstead);
    if (res.destroyed) return;
    const instead = rule && typeof rule.apply === "object" && "answerAfterwards" in rule.apply ? rule.apply.answerAfterwards : null;
    const passedOn = rule && typeof rule.apply === "object" && "sendInstead" in rule.apply ? Buffer.from(JSON.stringify(rule.apply.sendInstead(JSON.parse(body.toString("utf8"))))) : body;
    const headers: IncomingMessage["headers"] = { ...req.headers, "content-length": String(passedOn.length) };
    if (currentRelease) delete headers["x-tako-for-device"];
    const out = request({ host: server, port: options.port, path: req.url, method: req.method, headers, localAddress: req.socket.remoteAddress }, (answer) => {
      if (instead) return void answer.resume().on("end", () => reply(res, sent, instead));
      if (currentRelease && sent.route === "identity") return void json(answer).then((body) => {
        const { checksRecipient: _, ...identity } = body as { checksRecipient?: boolean };
        res.writeHead(answer.statusCode!, { "content-type": "application/json" }).end(JSON.stringify(identity));
      });
      res.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(res);
    });
    out.on("error", () => res.destroy());
    res.on("close", () => out.destroy());
    out.end(passedOn);
  });
  await new Promise<void>((resolve, reject) => proxy.once("error", reject).listen(options.port, options.listenOn, resolve));
  return {
    address: options.listenOn,
    leadTo: (next) => { server = next; },
    actAsCurrentRelease: (on) => { currentRelease = on; },
    passed,
    open: () => open,
    hold: (matches) => add(matches, "hold"),
    slowDown: (matches, ms) => add(matches, { slowMs: ms }),
    answerInstead: (matches, answer) => add(matches, { answerInstead: answer }),
    replaceAnswer: (matches, answer) => add(matches, { answerAfterwards: answer }),
    replaceInput: (matches, rewrites) => add(matches, { sendInstead: rewrites }),
    letEverythingThrough: () => { for (const letThrough of rules.values()) letThrough(); },
    close: async () => {
      proxy.closeAllConnections();
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    },
  };
}
