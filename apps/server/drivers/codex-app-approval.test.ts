import { expect, it } from "vite-plus/test";

import { mcpAppApprovalForm } from "./codex-app-approval.ts";

const form = (values: string[]) => mcpAppApprovalForm({
  mode: "form", message: "Allow ChatGPT to use Gmail?",
  requestedSchema: { required: ["decision"], properties: { decision: { enum: values } } },
})?.allowResult.content;

it("answers with the form's one-time approval, however it is worded", () => {
  for (const value of ["approve", "approved", "accepted", "allowed", "allow_once", "once"]) expect(form(["decline", value])).toEqual({ decision: value });
  expect(form(["decline", "always_approve", "approved_for_session"])).toBeUndefined();
});
