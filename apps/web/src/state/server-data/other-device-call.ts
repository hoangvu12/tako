import type { Dispatch } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { liveCallFromFrame, nextLiveCallLookup } from "../live-call";
import type { Action } from "../store";
import { sendTo } from "./changes";

export async function hangUpOnOtherDevice(callId: string, since: number, dispatch: Dispatch<Action>): Promise<void> {
  try {
    await sendTo(THIS_DEVICE, { path: "/api/voice/call/end", method: "POST", body: { callId } });
  } catch {
    try {
      const seq = nextLiveCallLookup();
      const answer = liveCallFromFrame(await sendTo<unknown>(THIS_DEVICE, { path: "/api/voice/call", method: "GET" }));
      if (answer) dispatch({ type: "liveCallLookup", call: answer.call, since, seq });
    } catch {
    }
  }
}
