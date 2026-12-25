// Each macOS app is built for one CPU (electron-builder.yml `mac.target`),
// so a native file it carries must be that CPU's own.
import { execFile } from "node:child_process";
import { open } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const LIPO = "/usr/bin/lipo";
// Fat headers are big-endian; thin 32/64-bit headers appear in both byte orders.
const MACH_O_MAGIC = new Set([0xcafebabe, 0xcafebabf, 0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]);

/** Node/electron-builder arch name -> lipo arch name. */
export const LIPO_ARCH = { arm64: "arm64", x64: "x86_64" };

export async function isMachO(file) {
  const handle = await open(file, "r");
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0);
    return bytesRead === 4 && MACH_O_MAGIC.has(buffer.readUInt32BE(0));
  } finally {
    await handle.close();
  }
}

export async function machOArchs(file) {
  const { stdout } = await run(LIPO, ["-archs", file]);
  return stdout.trim().split(/\s+/);
}
