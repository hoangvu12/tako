import { describe, expect, it } from "vite-plus/test";

import { HELD_SECRET_MASK, redactSecrets } from "./redact.ts";
import { askInputSummary, commandSummary, previewIsPartial, toolDetailPreview } from "./tool-summary.ts";

describe("toolDetailPreview", () => {
  it("keeps useful input and results while removing nested credentials and binary data", () => {
    const preview = toolDetailPreview({ command: "echo hello", password: "short", headers: { Cookie: "session=private", Authorization: "Bearer secret" }, result: [{ type: "text", text: "hello" }, { type: "image", data: "private-base64" }] });
    expect(preview).toContain("echo hello");
    expect(preview).toContain("hello");
    for (const secret of ["short", "session=private", "Bearer secret", "private-base64"]) expect(preview).not.toContain(secret);
    expect(preview).toMatch(/«redacted \d+ chars»/);
    expect(preview).toContain("[binary content omitted]");
  });
  it("redacts before shortening and bounds recursive or oversized payloads", () => {
    const token = `ghp_${"a".repeat(36)}`;
    const preview = toolDetailPreview(`${"x".repeat(5998)} ${token}`)!;
    expect(preview).not.toContain("ghp_");
    expect(preview).toContain("preview shortened");
    expect(preview.length).toBeLessThan(6050);
    expect(toolDetailPreview("x".repeat(256001))).toBe("[large content omitted]");
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(toolDetailPreview(cycle)).toContain("additional data omitted");
    expect(toolDetailPreview(Array.from({ length: 100 }, () => "item"))).toContain("additional items omitted");
    expect(toolDetailPreview({ first: " ".repeat(255_999), second: `ghp_${"a".repeat(36)}` })).not.toContain("ghp_");
    expect(toolDetailPreview({ url: "data:image/png;base64,private-pixels", blob: "more-pixels" })).not.toContain("pixels");
  });
  it("does not invent output and preserves failure text or primitive results", () => {
    expect(toolDetailPreview(undefined)).toBeUndefined();
    expect(toolDetailPreview({})).toBeUndefined();
    expect(toolDetailPreview("permission denied")).toBe("permission denied");
    expect(toolDetailPreview(false)).toBe("false");
    expect(toolDetailPreview({ api_key: 1234 })).not.toContain("1234");
    expect(toolDetailPreview(1234n)).toBe("1234");
  });
  it("scrubs structured JSON inside native text results without changing ordinary prose", () => {
    const preview = toolDetailPreview([{ type: "text", text: JSON.stringify({ message: "request completed", password: "tiny", headers: { Cookie: "sid=x" }, env: [{ name: "API_KEY", value: "small" }] }) }]);
    expect(preview).toContain("request completed");
    for (const secret of ["tiny", "sid=x", "small"]) expect(preview).not.toContain(secret);
    expect(toolDetailPreview("[1,2 invalid json")).toBe("[1,2 invalid json");
    expect(toolDetailPreview("plain output\nsecond line")).toBe("plain output\nsecond line");
  });
});

describe("commandSummary", () => {
  it("is the shell command, cut at 200", () => {
    expect(commandSummary({ command: "pnpm control:Tako doctor --url http://127.0.0.1:1", url: "x" }))
      .toBe("pnpm control:Tako doctor --url http://127.0.0.1:1");
    expect(commandSummary({ command: "x".repeat(260) })).toBe("x".repeat(200));
  });

  it("says nothing for a call that runs no command: a Read, an Edit, a fetch", () => {
    expect(commandSummary({ file_path: "/tmp/notes.md" })).toBeUndefined();
    expect(commandSummary({ file_path: "scripts/control-tako.ts", old_string: "a", new_string: "b" })).toBeUndefined();
    expect(commandSummary({ url: "https://example.com/docs" })).toBeUndefined();
    expect(commandSummary({ question: "Which one?" })).toBeUndefined();
    expect(commandSummary({ command: "click", ref_id: "@s1:e1" }, "mcp__computer__desktop_act")).toBeUndefined();
    expect(commandSummary({})).toBeUndefined();
    expect(commandSummary(undefined)).toBeUndefined();
    expect(commandSummary(null)).toBeUndefined();
    expect(commandSummary("ls")).toBeUndefined();
    expect(commandSummary(["ls"])).toBeUndefined();
  });

  it("collapses a multi-line command onto one line", () => {
    expect(commandSummary({ command: "cd repo &&\n  pnpm test \\\n  --run" })).toBe("cd repo && pnpm test \\ --run");
  });

  it("redacts credentials before cutting, so a sliced key cannot slip through", () => {
    // The token starts at column 186: cutting first would leave "ghp_" plus ten characters, too short for the github shape.
    const token = `ghp_${"a".repeat(36)}`;
    const summary = commandSummary({ command: `${"x".repeat(180)} curl ${token} https://api` });
    expect(summary).not.toContain("ghp_");
    expect(summary).toContain("«redacted 40 chars»".slice(0, 14));
    expect(summary!.length).toBeLessThanOrEqual(200);
  });
});

describe("askInputSummary", () => {
  it("prefers a question, at its longer limit", () => {
    const question = "Which of these should I keep? ".repeat(12);
    expect(askInputSummary({ question, command: "ls" })).toBe(question.trim());
  });

  it("keeps a multi-line command multi-line: the card shows it as it will run", () => {
    expect(askInputSummary({ command: "cd repo &&\n  pnpm test \\\n  --run" })).toBe("cd repo &&\n  pnpm test \\\n  --run");
    expect(askInputSummary({ command: "x".repeat(260) })).toBe("x".repeat(200));
  });

  it("falls back to a url, then to a file's path with what is written, then to the arguments as JSON, then to nothing", () => {
    expect(askInputSummary({ url: "https://example.com/docs" })).toBe("https://example.com/docs");
    expect(askInputSummary({ file_path: "/tmp/notes.md" })).toBe("/tmp/notes.md");
    expect(askInputSummary({ file_path: "/tmp/notes.md", content: "hello\nthere" })).toBe("/tmp/notes.md\nhello\nthere");
    expect(askInputSummary({ file_path: "/tmp/notes.md", old_string: "a", new_string: "b" })).toBe("/tmp/notes.md\nb");
    expect(askInputSummary({ query: "ferry times" })).toBe('{"query":"ferry times"}');
    expect(askInputSummary({})).toBeUndefined();
    expect(askInputSummary(undefined)).toBeUndefined();
    expect(askInputSummary(["ls"])).toBeUndefined();
  });

  it("redacts a key in a url", () => {
    expect(askInputSummary({ url: `https://h/?api_key=${"k".repeat(24)}` })).toBe("https://h/?api_key=«redacted 24 chars»");
  });
});

describe("what a bot types", () => {
  const PASSWORD = "hunter-2-long", steps = (...list: unknown[]) => ({ steps: list });
  const says = (input: unknown) => [toolDetailPreview(input), toolDetailPreview(JSON.stringify(input)), askInputSummary(input), JSON.stringify(redactSecrets({ arguments: JSON.stringify(input) })), JSON.stringify(redactSecrets({ input }))];

  it.each([
    ["into a field called password", steps({ do: "type", name: "Password", text: PASSWORD })],
    ["into a field whose name says nothing", steps({ do: "type", name: "Geheimwort", text: PASSWORD })],
    ["by the field's number", steps({ do: "type", number: 4, near: "Name", text: PASSWORD })],
    ["at a place", steps({ do: "type", x: 10, y: 20, text: PASSWORD })],
    ["in a script step", steps({ do: "script", text: `await type("Password", "${PASSWORD}")` })],
    ["behind a comment with an apostrophe", steps({ do: "script", text: `// don't wait\nawait type("Word", "${PASSWORD}")` })],
    ["behind a pattern with a quote", steps({ do: "script", text: `const at = /"/u; await type("Word", '${PASSWORD}')` })],
    ["in an answer to the page", steps({ do: "press", name: "Unlock", dialog: "accept", promptText: PASSWORD })],
    ["in the script a schedule checks with", { check: { type: "script", code: `await tako("control", { job: { name: "sign-in", fill: { word: "${PASSWORD}" } } })` } }],
    ["in a script of several tools", { title: "Sign in", script: `await tako("control", { steps: [{ do: "type", name: "Password", text: "${PASSWORD}" }] })` }],
    ["for a job it knows", { job: { name: "sign-in", fill: { word: PASSWORD } } }],
    ["for a job it learns", { learn: { title: "Sign in", lists: 1, changes: { word: PASSWORD } } }],
    ["with the older browser tool", { selector: "Password", text: PASSWORD }],
  ])("is hidden %s", (_where, input) => {
    for (const said of says(input)) expect(said).not.toContain(PASSWORD);
  });

  it("still says where it was typed", () => {
    for (const said of says(steps({ do: "type", name: "Search", text: "red mugs" }, { do: "script", text: "await type('Colour', 'red')" }))) for (const field of ["Search", "Colour"]) expect(said).toContain(field);
  });

  it("leaves lists of changes of other tools as they are", () => {
    const input = { changes: [{ path: "a.ts" }], fill: { colour: "red" } };
    expect(redactSecrets(input)).toEqual(input);
  });
});

describe("previewIsPartial", () => {
  it("is false for arguments shown whole", () => {
    expect(previewIsPartial(toolDetailPreview({ command: "git status", description: "Show the tree" })!)).toBe(false);
    expect(previewIsPartial(commandSummary({ command: "pnpm exec vitest run server/a.test.ts" })!)).toBe(false);
    expect(previewIsPartial("ls [a-z]* && echo redacted")).toBe(false);
  });

  it("is true wherever a preview left something out, masked it or cut it", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const partial = [
      toolDetailPreview({ command: "curl x", password: "short" }),
      toolDetailPreview({ result: [{ type: "image", data: "private-base64" }] }),
      toolDetailPreview("x".repeat(256_001)),
      toolDetailPreview(cycle),
      toolDetailPreview(Array.from({ length: 100 }, () => "item")),
      toolDetailPreview(Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`field${index}`, index]))),
      toolDetailPreview("x".repeat(7_000)),
      toolDetailPreview({ command: `curl -H "x: ghp_${"a".repeat(36)}" https://api` }),
      commandSummary({ command: `curl ghp_${"a".repeat(36)} https://api` }),
      `login ${HELD_SECRET_MASK}`,
    ];
    for (const preview of partial) expect(previewIsPartial(preview!), preview).toBe(true);
  });
});
