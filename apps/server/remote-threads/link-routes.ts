import { z } from "zod";

import { workPlace } from "../carried-work/work-place.ts";
import { handedSchema } from "../host/handed-on.ts";
import { passedOnSchema } from "../passed-on.ts";
import { workOriginSchema } from "../peer-provenance.ts";
import { linkRoute } from "../device-link/route.ts";
import { jobFilesSchema } from "../runtime/store.ts";
import { botApps, readOnlyApprovals, remoteScope } from "./persona.ts";

const modelSelection = z.object({ instanceId: z.string().min(1), model: z.string().min(1) });

export const remoteThreadState = z.enum(["running", "queued", "waiting-on-you", "done", "failed"]);
export type RemoteThreadState = z.infer<typeof remoteThreadState>;

export const remoteParent = z.object({ botId: z.string().min(1), botName: z.string(), threadId: z.string().min(1) });

export const startRemoteThread = linkRoute("remote-thread-start",
  z.object({
    parent: remoteParent,
    startId: z.string().optional(),
    title: z.string().trim().min(1).max(80),
    message: z.string().trim().min(1).max(100_000),
    place: workPlace.extend({ project: z.string().min(1) }).optional(),
    modelSelection,
    engineNamed: z.boolean().default(true),
    origin: workOriginSchema,
    passedOn: passedOnSchema.optional(),
    botId: z.string().min(1),
    ownerDeviceId: z.string().min(1).optional(),
    botName: z.string(),
    plain: z.boolean(),
    toolScope: remoteScope.optional(),
    apps: botApps.optional(),
    approvals: readOnlyApprovals.optional(),
    depth: z.number().int().min(1).default(1),
    outside: z.boolean().default(false),
    startedByPerson: z.boolean().default(false),
    handed: handedSchema.optional(),
  }),
  z.object({ threadId: z.string(), botId: z.string(), title: z.string(), state: remoteThreadState, position: z.number().int().optional(), error: z.string().optional(), warning: z.string().optional() }));

export const registerRemoteThread = linkRoute("remote-thread-register",
  z.object({ startId: z.string(), threadId: z.string().min(1), title: z.string() }),
  z.object({ registered: z.boolean() }));

export const limitRemoteThreads = linkRoute("remote-thread-read-only",
  z.object({ readOnly: z.record(z.string(), z.boolean()).default({}) }),
  z.object({}));

export const reportRemoteThread = linkRoute("remote-thread-report",
  z.object({ threadId: z.string().min(1), parentThreadId: z.string().min(1), messageId: z.string().optional(), ok: z.boolean(), result: z.string(),
    stopped: z.boolean().optional(), files: jobFilesSchema.optional(), handed: handedSchema.optional() }),
  z.object({ delivered: z.boolean() }));

export const remoteThreadStates = linkRoute("remote-thread-states",
  z.object({ threadIds: z.array(z.string().min(1)).max(500) }),
  z.object({ states: z.record(z.string(), remoteThreadState), lastActivityAt: z.record(z.string(), z.number()).optional() }));

export const livesOnThisDevice = linkRoute("remote-thread-lives-here",
  z.union([z.strictObject({ bot: z.string().min(1) }), z.strictObject({ thread: z.string().min(1) })]),
  z.object({ lives: z.boolean() }));
