// Owner/admin routes for the person's mailboxes. A client session never reaches these: request-auth denies any route not
// on its allow-list. No answer ever carries a password, and from any client but this computer's own app one arrives sealed
// (apps/server/sealed-fields.ts) for the address and the servers it is sent with.
import { z } from "zod";

import { emailSealTarget } from "../../../packages/shared/email.ts";
import type { CardSealer } from "../card-seal.ts";
import type { EmailService } from "../email/service.ts";
import { unsealFields } from "../sealed-fields.ts";
import { PASS, type RouteHandler } from "./table.ts";

const mailbox = z.object({
  address: z.string().trim().min(3).max(320),
  imapHost: z.string().trim().max(253).optional(),
  imapPort: z.number().int().min(1).max(65_535).optional(),
  smtpHost: z.string().trim().max(253).optional(),
  smtpPort: z.number().int().min(1).max(65_535).optional(),
  username: z.string().trim().max(320).optional(),
});
const body = mailbox.extend({ password: z.string().min(1).max(4_096) }).strict();

const ACCOUNT = /^\/api\/email\/accounts\/([^/]{3,960})$/u;

export function createEmailRoutes({ service, sealer }: { service: EmailService; sealer: CardSealer }): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/email" && !path.startsWith("/api/email/")) return PASS;
    if (!auth.scopes.includes("admin")) return json(res, 403, { error: "Only the owner or an admin can manage the mailboxes." });
    res.setHeader("Cache-Control", "no-store");
    if (path === "/api/email") return method === "GET" ? json(res, 200, service.status()) : json(res, 405, { error: "method not allowed" });
    if (path === "/api/email/accounts") {
      if (method !== "POST") return json(res, 405, { error: "method not allowed" });
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const raw = await readBody(req, 20_480);
      const named = mailbox.safeParse(raw);
      if (!named.success) return json(res, 400, { error: "Enter your email address and password." });
      const opened = await unsealFields(raw, { auth, sealer, purpose: "email.connect", target: emailSealTarget(named.data), fields: ["password"] });
      if (!opened.ok) return json(res, opened.status, opened.body);
      const parsed = body.safeParse(opened.body);
      if (!parsed.success) return json(res, 400, { error: "Enter your email address and password." });
      const answer = await service.connect(parsed.data);
      return json(res, 200, answer);
    }
    const one = ACCOUNT.exec(path);
    if (one && method === "DELETE") return json(res, 200, service.disconnect(decodeURIComponent(one[1]!)));
    return json(res, 404, { error: "not found" });
  };
}
