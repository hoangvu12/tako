import { describe, expect, it } from "vite-plus/test";

import { boxMemoryFrom } from "./box-memory.ts";

const GB = 1024 ** 3;

describe("the box's memory", () => {
  it("is the cgroup's limit only when one is set below the machine's memory", () => {
    expect(boxMemoryFrom(0, 16 * GB)).toEqual({ bytes: 16 * GB });
    expect(boxMemoryFrom(2 ** 64 - 1, 8 * GB)).toEqual({ bytes: 8 * GB });
    expect(boxMemoryFrom(GB, 8 * GB)).toEqual({ bytes: GB });
  });
});
