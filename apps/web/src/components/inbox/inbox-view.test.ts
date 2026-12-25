import { describe, expect, it } from "vite-plus/test";

import { approvalRow, inboxView, messageRow, questionRow, reportRow, settledRow } from "@/testing/inbox-fixture";
import { askOf, closeResponse, listedRows, quickActions, subjectOf } from "./inbox-view";

describe("the inbox's lines", () => {
  it("lists what waits on the person and their news as one list, newest first, and leaves settled lines out", () => {
    expect(listedRows(inboxView()).map((row) => row.id)).toEqual([approvalRow.id, questionRow.id, messageRow.id, reportRow.id]);
    expect(listedRows(inboxView([reportRow, approvalRow])).map((row) => row.id)).toEqual([approvalRow.id, reportRow.id]);
    expect(listedRows(null)).toEqual([]);
  });

  it("answers only an ask that is still open: news and a settled ask offer no answer", () => {
    expect([approvalRow, questionRow, messageRow, reportRow, settledRow].map(askOf)).toEqual(["approval", "question", null, null, null]);
  });
});

describe("a row's actions", () => {
  it("offers an approval's own answer first, a question's reply and close, news its done, anything else its chat", () => {
    expect(quickActions(approvalRow)).toEqual(["allow", "deny", "reply"]);
    expect(quickActions(questionRow)).toEqual(["reply", "close"]);
    expect(quickActions(messageRow)).toEqual(["done", "open"]);
    expect(quickActions(reportRow)).toEqual(["done", "open"]);
    expect(quickActions(settledRow)).toEqual(["open"]);
  });

  it("names each line's subject plainly, or by the conversation a message came from", () => {
    expect([approvalRow, questionRow, reportRow].map(subjectOf)).toEqual(["Approval", "Question", "Routine report"]);
    expect(subjectOf(messageRow)).toBe("Launch news");
  });

  it("closes a question without an answer, and an approval as a deny", () => {
    expect(closeResponse(questionRow)).toMatchObject({ behavior: "answer", dismiss: true });
    expect(closeResponse(approvalRow)).toMatchObject({ behavior: "deny" });
  });
});
