import { expect, it } from "vite-plus/test";

import { VisibleSet } from "../bot-visibility.ts";
import { takesChangedThreads } from "./thread-frames.ts";

const bots = [{ id: "scout", threadId: "team-chat", tasks: [{ threadId: "team-chat" }, { threadId: "someone-elses" }] }];
const admin = { changedThreads: true, admin: true, viewer: { kind: "all" as const, email: "admin@example.test" } };

it("keeps an admin of a Team Cloud on whole frames, which leave out other people's conversations", () => {
  const onTeamCloud = new VisibleSet(bots, admin.viewer, undefined, { of: (threadId) => (threadId === "someone-elses" ? "member:p_other" : "team"), person: "p_admin" });
  expect(onTeamCloud.thread("someone-elses")).toBe(false);
  expect(takesChangedThreads(admin, onTeamCloud)).toBe(false);
  expect(takesChangedThreads(admin, new VisibleSet(bots, admin.viewer))).toBe(true);
});
