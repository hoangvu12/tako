import type { ReadAnswer, ResponseRead } from "./cdp-read.ts";
import { createFxTwitterProvider } from "./fxtwitter.ts";
import { createNitterProvider } from "./nitter.ts";
import { createOembedProvider } from "./oembed.ts";
import { XRouter } from "./router.ts";
import { createSessionProvider, graphqlOp, XAccountStore, type XAskAnswer, type XSessionProvider, type XSessionTarget } from "./session.ts";
import { createSyndicationProvider } from "./syndication.ts";
import { createTregProvider } from "./treg.ts";

export function createXRouter(deps: { session?: XSessionProvider } = {}): XRouter {
  return new XRouter({
    providers: [
      createSyndicationProvider(),
      createFxTwitterProvider(),
      createNitterProvider(),
      createOembedProvider(),
      createTregProvider(),
    ],
    ...(deps.session ? { session: deps.session } : {}),
  });
}

export function createServerXRouter(deps: {
  dataDir: string;
  askPerson: (input: { botId: string; threadId: string; title: string; subtitle: string; options: string[] }) => Promise<XAskAnswer>;
  target: (botId: string, threadId?: string) => Promise<XSessionTarget | null>;
  readResponses: (target: XSessionTarget, request: ResponseRead) => Promise<ReadAnswer>;
}): XRouter {
  return createXRouter({
    session: createSessionProvider({
      store: new XAccountStore(deps.dataDir),
      askPerson: deps.askPerson,
      browser: {
        target: deps.target,
        read: (target, request) => deps.readResponses(target, { url: request.url, wanted: (url) => graphqlOp(url, request.ops), enough: (names) => request.ops.every((op) => names.has(op)), timeoutMs: request.timeoutMs }),
      },
    }),
  });
}
