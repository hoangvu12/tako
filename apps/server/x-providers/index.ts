import type { ServiceCredential } from "../service-credentials.ts";
import type { ResearchClient } from "../research.ts";
import type { ReadAnswer, ResponseRead } from "./cdp-read.ts";
import { createOembedProvider } from "./oembed.ts";
import { XRouter } from "./router.ts";
import { createSessionProvider, graphqlOp, XAccountStore, type XAskAnswer, type XSessionProvider, type XSessionTarget } from "./session.ts";
import { createSyndicationProvider } from "./syndication.ts";
import { createTregProvider } from "./treg.ts";
import { createWebSearchProvider } from "./websearch.ts";
import { createXPageProvider } from "./xpage.ts";

export function createXRouter(deps: { research: (credential: ServiceCredential) => ResearchClient; session?: XSessionProvider }): XRouter {
  return new XRouter({
    providers: [
      createSyndicationProvider(),
      createXPageProvider(),
      createOembedProvider(),
      createWebSearchProvider({ research: deps.research }),
      createTregProvider(),
    ],
    ...(deps.session ? { session: deps.session } : {}),
  });
}

export function createServerXRouter(deps: {
  dataDir: string;
  research: (credential: ServiceCredential) => ResearchClient;
  askPerson: (input: { botId: string; threadId: string; title: string; subtitle: string; options: string[] }) => Promise<XAskAnswer>;
  target: (botId: string, threadId?: string) => Promise<XSessionTarget | null>;
  readResponses: (target: XSessionTarget, request: ResponseRead) => Promise<ReadAnswer>;
}): XRouter {
  return createXRouter({
    research: deps.research,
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
