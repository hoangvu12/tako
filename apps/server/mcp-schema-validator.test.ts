import { describe, expect, it } from "vite-plus/test";
import { compileServerToolSchema, lenientToolValidator } from "./mcp-schema-validator.ts";

describe("lenientToolValidator", () => {
  const accepts = (property: object, value: unknown) => lenientToolValidator({ type: "object", properties: { when: property } })!({ when: value });

  it("never refuses a value the server's own schema takes", () => {
    expect(accepts({ oneOf: [{ type: "string", format: "date" }, { type: "string", format: "date-time" }] }, "2026-12-25")).toBe(true);
    expect(accepts({ type: "string", not: { pattern: "^x" } }, "abc")).toBe(true);
    expect(accepts(JSON.parse('{ "if": { "pattern": "^x" }, "then": { "minLength": 9 } }'), "abc")).toBe(true);
    expect(lenientToolValidator({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
      patternProperties: { "^x-": { type: "string" } }, unevaluatedProperties: false })!({ "x-tag": "a" })).toBe(true);
  });

  it("never refuses it when the dropped part sits behind a reference or a count", () => {
    const dates = { $defs: { day: { type: "string", format: "date" }, time: { type: "string", format: "date-time" } } };
    const either = { oneOf: [{ $ref: "#/$defs/day" }, { $ref: "#/$defs/time" }] };
    expect(lenientToolValidator({ type: "object", ...dates, properties: { when: either } })!({ when: "2026-12-25" })).toBe(true);
    expect(lenientToolValidator({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
      properties: { tags: { type: "array", contains: { type: "string", pattern: "^x" }, maxContains: 1 } } })!({ tags: ["xa", "b", "c"] })).toBe(true);
  });

  it("still refuses what a choice without a pattern or format rules out", () => {
    const choice = { oneOf: [{ type: "string" }, { type: "number" }] };
    expect(accepts(choice, "a")).toBe(true);
    expect(accepts(choice, true)).toBe(false);
  });
});

describe("compileServerToolSchema", () => {
  it("compiles a schema once and keys it by its whole text", () => {
    const schema = { type: "object", properties: { id: { type: "string" } }, required: ["id"] };
    const first = compileServerToolSchema(schema);
    expect(compileServerToolSchema(JSON.parse(JSON.stringify(schema)))).toBe(first);
    const other = compileServerToolSchema({ ...schema, required: [] });
    expect(other).not.toBe(first);
    expect(first({})).toBe(false);
    expect(other({})).toBe(true);
  });

  it("still refuses a schema it cannot hold, every time", () => {
    const broken = { type: "object", properties: { id: { type: "string", pattern: "(" } } };
    expect(() => compileServerToolSchema(broken)).toThrow(/could not be validated/);
    expect(() => compileServerToolSchema(broken)).toThrow(/could not be validated/);
  });
});
