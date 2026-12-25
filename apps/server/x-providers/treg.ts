import { createXClient } from "../x-research.ts";
import { XSkip, type XCall, type XProvider } from "./types.ts";

export function createTregProvider(): XProvider {
  const clientFor = (call: XCall) => {
    if (!call.credential) throw new XSkip("not_set_up");
    return createXClient(call.credential);
  };
  return {
    id: "treg",
    emptyIsAnswer: false,
    search: (input, call) => clientFor(call).search(input),
    userPosts: (input, call) => clientFor(call).userPosts(input),
    post: (input, call) => clientFor(call).post(input),
    profile: (handle, call) => clientFor(call).profile(handle),
  };
}
