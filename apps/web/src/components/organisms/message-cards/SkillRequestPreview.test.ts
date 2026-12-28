import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { SkillFiles } from "./SkillRequestPreview";
import type { SkillRequestCardData } from "../../../../../../packages/shared/skill-request";

const request = (extra: Partial<SkillRequestCardData> = {}): SkillRequestCardData => ({
  version: 1,
  requestId: "request",
  botId: "bot",
  threadId: "thread",
  stagedId: "staged",
  action: "update",
  name: "expense-rules",
  gist: "Moves rules out",
  source: "learn:conversation",
  preview: "---\nname: expense-rules\n---\n\nFor edge cases, read references/edge-cases.md.\n",
  sha256: "a".repeat(64),
  warnings: [],
  createdAt: 0,
  ...extra,
});

describe("SkillFiles", () => {
  it("shows every reference file in full beside SKILL.md", () => {
    const html = renderToStaticMarkup(createElement(SkillFiles, {
      request: request({
        references: [{ path: "references/edge-cases.md", content: "# Edge cases\n\n- Receipts over 50 need a manager." }],
        referencesSha256: "b".repeat(64),
      }),
    }));
    expect(html).toContain("For edge cases, read references/edge-cases.md.");
    expect(html).toContain("references/edge-cases.md");
    expect(html).toContain("Receipts over 50 need a manager.");
  });
});
