import { z } from "zod";

import type { ModelSelection } from "../contracts.ts";
import { carriedWork } from "../carried-work/pack.ts";
import { carriedChatsSchema } from "../device-move/chats.ts";
import { linkRoute } from "../device-link/route.ts";
import { botApps, readOnlyApprovals, remoteScope } from "../remote-threads/persona.ts";
import { remoteParent } from "../remote-threads/link-routes.ts";

const modelSelection = z.custom<ModelSelection>((value) => z.object({ instanceId: z.string().min(1), model: z.string().min(1) }).loose().safeParse(value).success);
const threadId = z.string().min(1);

export const movedThread = z.object({
  threadId,
  title: z.string(),
  bot: z.object({ ownerDeviceId: z.string().min(1), botId: z.string().min(1) }),
  botName: z.string(),
  parent: remoteParent.optional(),
  trackedBy: z.string().min(1),
  plain: z.boolean().optional(),
  depth: z.number().int().min(1),
  toolScope: remoteScope.optional(),
  apps: botApps.optional(),
  approvals: readOnlyApprovals.optional(),
  modelSelection,
  goesOn: z.boolean(),
  askedByPerson: z.boolean(),
});
export type MovedThread = z.infer<typeof movedThread>;

export const threadMoveLook = linkRoute("thread-move-look",
  z.object({ botId: z.string(), modelSelection, askedByPerson: z.boolean(), path: z.string().min(1), offered: z.array(z.string()).max(5_000) }),
  z.object({ held: z.array(z.string()) }));

export const threadMoveArrive = linkRoute("thread-move-arrive",
  z.object({
    thread: movedThread,
    project: z.string().min(1),
    path: z.string().min(1),
    subfolder: z.string(),
    commitsGoBack: z.boolean(),
    work: carriedWork,
    chats: carriedChatsSchema,
    files: z.object({ work: z.string(), transcript: z.string(), shown: z.array(z.object({ path: z.string().regex(/^(?:attachments|app-docs\/\w+)\/[^/\\]+$/u), file: z.string() })) }),
  }),
  z.object({}));

export const threadMoveLive = linkRoute("thread-move-live", z.object({ threadId }), z.object({}));

export const threadMovedTo = linkRoute("thread-moved-to", z.object({ threadId, to: z.string().min(1), goesOn: z.boolean() }), z.object({}));

export const threadMoveDrop = linkRoute("thread-move-drop", z.object({ threadId }), z.object({}));
