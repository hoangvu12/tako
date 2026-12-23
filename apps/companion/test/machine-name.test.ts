import { expect, it } from "vite-plus/test";

import { machineNameFromConfig } from "../src/machine-name.ts";

it("takes the computer's own name, and none from an answer that has none", () => {
  expect(machineNameFromConfig({ computerName: " Studio PC " })).toBe("Studio PC");
  expect(machineNameFromConfig({})).toBe("");
  expect(machineNameFromConfig(null)).toBe("");
  expect(machineNameFromConfig({ computerName: 7 })).toBe("");
});
