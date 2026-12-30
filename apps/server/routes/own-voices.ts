import type { IncomingMessage } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { COPYING_MODEL_IDS } from "../../../packages/shared/own-voices.ts";
import { encodeWav } from "../local-voice/wav.ts";
import type { RequestAuth } from "../request-auth.ts";
import { hearsSchema } from "../voice/config.ts";
import { SpeakerAgreed } from "../voice/own/agreed.ts";
import type { BotInChat } from "../voice/own/asked-by-bots.ts";
import { ChangedSince, type OwnVoices } from "../voice/own/own-voices.ts";
import { partSchema } from "../voice/own/part.ts";
import { partOf } from "../voice/own/recording.ts";
import { WorkRefused, type Read } from "../voice/own/works.ts";
import { SPOKEN_RATE } from "../voice/speaking/contract.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

const MOST_BYTES = 500 * 1024 * 1024;
const VOICE = /^\/api\/voice\/own\/([\w-]{1,80})$/;
const SHOW = /^\/api\/voice\/own\/([\w-]{1,80})\/show$/;
const VOICES_WORK = /^\/api\/voice\/own\/([\w-]{1,80})\/work$/;
const USE = /^\/api\/threads\/([\w-]+)\/own-voice\/([\w-]+)\/use$/;
const RECORD_AGAIN = /^\/api\/threads\/([\w-]+)\/own-voice\/([\w-]+)\/record-again$/;
const VOICE_AGAIN = /^\/api\/voice\/own\/([\w-]{1,80})\/again$/;
const WORK = /^\/api\/voice\/own\/works\/([\w-]{1,80})$/;
const RECORDING = /^\/api\/voice\/own\/works\/([\w-]{1,80})\/recording$/;
const SOUND = /^\/api\/voice\/own\/works\/([\w-]{1,80})\/sound$/;
const MAKE = /^\/api\/voice\/own\/works\/([\w-]{1,80})\/make$/;
const DICTATION = /^\/api\/voice\/own\/works\/([\w-]{1,80})\/dictation$/;
const WORDS = /^\/api\/voice\/own\/works\/([\w-]{1,80})\/words$/;
const WORK_AGAIN = /^\/api\/voice\/own\/works\/([\w-]{1,80})\/again$/;

const name = z.string().trim().min(1).max(60);
const model = z.enum(COPYING_MODEL_IDS);
const received = z.object({ name: z.string().trim().min(1).max(200), read: z.string().trim().min(1).max(500).optional(), language: z.string().trim().min(2).max(10).optional() });
const receivedFor = received.extend({ model });
const yes = z.strictObject({ name, model, speakerAgreed: z.literal(true), keepRecording: z.boolean(), dictation: hearsSchema.optional() });
const goesOnWith = z.strictObject({ dictation: hearsSchema });
const wordsOf = z.strictObject({ part: partSchema });
const change = z.strictObject({ part: partSchema.optional(), words: z.string().trim().min(1).max(1_000).optional() });
const copyAsked = z.strictObject({ attachment: z.string().min(1).optional(), name: name.optional(), model: model.optional(), forBot: z.string().optional() });
const used = z.strictObject({ undo: z.literal(true).optional() });
const shown = z.strictObject({ forBot: z.string().optional() });
const renamed = z.strictObject({ name });
const stretch = z.object({ from: z.coerce.number(), to: z.coerce.number() }).pipe(partSchema);

class TooLarge extends Error {}

/** Answering before the upload is read to its end resets the connection on Windows instead of delivering the 413. */
async function* atMost(bytes: number, sound: IncomingMessage): AsyncGenerator<Buffer> {
  let left = bytes;
  for await (const piece of sound as AsyncIterable<Buffer>) {
    left -= piece.byteLength;
    if (left >= 0) yield piece;
  }
  if (left < 0) throw new TooLarge();
}

const readAloud = ({ read, language }: z.output<typeof received>): Read | undefined => read && language ? { sentence: read, language } : undefined;

export interface OwnVoicesRouteDeps {
  own: OwnVoices;
  isOn(): boolean;
  agreed(auth: RequestAuth, req: IncomingMessage): SpeakerAgreed | null;
}

export function createOwnVoicesRoutes({ own, isOn, agreed }: OwnVoicesRouteDeps): RouteHandler {
  const { works } = own;

  function askedBy(auth: RequestAuth): BotInChat | undefined {
    const threadId = auth.kind === "loopback" ? auth.askedInThread : undefined, botId = threadId && own.botIn(threadId);
    return threadId && botId ? { botId, threadId } : undefined;
  }

  async function answer({ req, res, url, path, method, auth, json, readBody }: RouteContext): Promise<typeof PASS | void> {
    const query = Object.fromEntries(url.searchParams), invalid = () => json(res, 400, { error: "That is not valid." });
    const sent = async <Body>(schema: z.ZodType<Body>): Promise<Body | undefined> => schema.safeParse(await readBody(req).catch(() => undefined)).data;

    if (method === "GET" && path === "/api/voice/own") return json(res, 200, own.all());
    if (method === "POST" && path === "/api/voice/own/works") {
      const asked = receivedFor.safeParse(query).data;
      return asked ? json(res, 201, await works.add(Readable.from(atMost(MOST_BYTES, req)), { name: asked.name, model: asked.model, read: readAloud(asked) })) : invalid();
    }

    const uses = method === "POST" && USE.exec(path);
    if (uses) {
      const body = await sent(used);
      return body ? json(res, 200, { card: own.useOnCard(uses[1]!, uses[2]!, body.undo === true) }) : invalid();
    }
    const recordsAgain = method === "POST" && RECORD_AGAIN.exec(path);
    if (recordsAgain) return json(res, 201, { work: await own.recordAgain(recordsAgain[1]!, recordsAgain[2]!) });

    const by = askedBy(auth), notABot = () => json(res, 409, { error: "Only a bot puts this in its chat." });
    if (method === "POST" && path === "/api/voice/own/works/from-chat") {
      if (!by) return notABot();
      const body = await sent(copyAsked);
      return body ? json(res, 201, await own.askToCopy(body, by)) : invalid();
    }
    const shows = method === "POST" && SHOW.exec(path)?.[1];
    if (shows) {
      if (!by) return notABot();
      const body = await sent(shown);
      if (!body) return invalid();
      own.show(shows, body.forBot, by);
      return json(res, 200, { ok: true });
    }

    const renames = method === "PATCH" && VOICE.exec(path)?.[1];
    if (renames) {
      const body = await sent(renamed);
      return body ? json(res, 200, own.rename(renames, body.name)) : invalid();
    }
    const removes = method === "DELETE" && VOICE.exec(path)?.[1];
    if (removes) return json(res, 200, { nowSpeakWith: await own.remove(removes) });
    const makesAnew = method === "POST" && VOICE_AGAIN.exec(path)?.[1];
    if (makesAnew) {
      const body = await sent(change);
      return body ? json(res, 200, own.again(makesAnew, body, by)) : invalid();
    }

    const opens = method === "GET" && VOICES_WORK.exec(path)?.[1];
    if (opens) return json(res, 200, own.workOf(opens));
    const reads = method === "GET" && WORK.exec(path)?.[1];
    if (reads) return json(res, 200, works.get(reads));
    const cancels = method === "DELETE" && WORK.exec(path)?.[1];
    if (cancels) {
      await works.remove(cancels);
      return json(res, 200, { ok: true });
    }
    const plays = method === "GET" && SOUND.exec(path)?.[1];
    if (plays) {
      const part = "from" in query || "to" in query ? stretch.safeParse(query) : undefined;
      if (part?.success === false) return invalid();
      const file = works.sound(plays), sound = part ? encodeWav(await partOf(file, part.data), SPOKEN_RATE) : undefined;
      res.writeHead(200, { "content-type": "audio/wav", "content-length": String(sound?.byteLength ?? (await stat(file)).size), "cache-control": "no-store" });
      if (sound) return void res.end(sound);
      return pipeline(createReadStream(file), res).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") throw error; });
    }
    const records = method === "PUT" && RECORDING.exec(path)?.[1];
    if (records) {
      const asked = received.safeParse(query).data;
      return asked ? json(res, 200, await works.recordAgain(records, Readable.from(atMost(MOST_BYTES, req)), { name: asked.name, read: readAloud(asked) })) : invalid();
    }
    const makes = method === "POST" && MAKE.exec(path)?.[1];
    if (makes) {
      const press = agreed(auth, req);
      if (!press) return json(res, 403, { error: "Only a person can say that this is their voice, or that the speaker agreed." });
      const body = await sent(yes);
      return body ? json(res, 200, works.make(makes, press, body)) : invalid();
    }
    const goesOn = method === "POST" && DICTATION.exec(path)?.[1];
    if (goesOn) {
      const body = await sent(goesOnWith);
      return body ? json(res, 200, works.goOnWith(goesOn, body.dictation)) : invalid();
    }
    const writesDown = method === "POST" && WORDS.exec(path)?.[1];
    if (writesDown) {
      const body = await sent(wordsOf), left = new AbortController();
      res.once("close", () => left.abort());
      return body ? json(res, 200, { words: await works.wordsIn(writesDown, body.part, left.signal) }) : invalid();
    }
    const triesAgain = method === "POST" && WORK_AGAIN.exec(path)?.[1];
    if (triesAgain) {
      const body = await sent(change);
      return body ? json(res, 200, works.again(triesAgain, body)) : invalid();
    }
    return PASS;
  }

  return async (context) => {
    const { res, req, path, json } = context;
    if (!(path.startsWith("/api/voice/own") || USE.test(path) || RECORD_AGAIN.test(path)) || !isOn()) return PASS;
    try {
      return await answer(context);
    } catch (error) {
      if (req.destroyed && !req.complete) return;
      if (error instanceof TooLarge) return json(res, 413, { error: "The recording is larger than 500 MB." });
      if (error instanceof ChangedSince) return json(res, 409, { error: error.message, code: "changed-since" });
      if (error instanceof WorkRefused) return json(res, error.status, { error: error.message });
      throw error;
    }
  };
}
