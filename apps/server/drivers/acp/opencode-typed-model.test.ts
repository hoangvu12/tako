import { expect, it } from "vite-plus/test";

import { typedOpenCodeModelId } from "../../../../packages/shared/opencode-model-id.ts";
import { declareTypedOpenCodeModel } from "./opencode-typed-model.ts";

it("declares a typed model beside a config written with comments and trailing commas", () => {
  const env: Record<string, string | undefined> = { OPENCODE_CONFIG_CONTENT: '{\n  // mine\n  "theme": "dark",\n}' };
  expect(declareTypedOpenCodeModel(env, typedOpenCodeModelId("acme/fast-1")!)).toBe("acme/fast-1");
  expect(JSON.parse(env.OPENCODE_CONFIG_CONTENT!)).toEqual({ theme: "dark", provider: { acme: { models: { "fast-1": {} } } } });
});
