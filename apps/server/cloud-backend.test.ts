import { describe, expect, it } from "vite-plus/test";

import { VPS_ALIAS_RESOURCES_ERROR, vpsAliasResourceChangeError } from "./cloud-backend.ts";

describe("cloud backend switching", () => {
  it("keeps an SSH alias attached while its VPS still has local computers", () => {
    expect(vpsAliasResourceChangeError(1)).toBe(VPS_ALIAS_RESOURCES_ERROR);
    expect(vpsAliasResourceChangeError(0)).toBeNull();
  });
});
