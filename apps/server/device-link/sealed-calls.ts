import { z } from "zod";

import { createSealer } from "../home/seal.ts";
import type { DeviceLink } from "./link.ts";
import { DeviceLinkError, linkRoute } from "./route.ts";

export const sealedCall = z.strictObject({ key: z.string(), sealed: z.string() });
type SealedCall = z.infer<typeof sealedCall>;

const SEALED_WITH_ANOTHER_KEY = 422;
const deviceHasANewKey = (error: unknown) => error instanceof DeviceLinkError && error.status === SEALED_WITH_ANOTHER_KEY;

export function sealedCalls(link: Pick<DeviceLink, "call" | "handle">, keyName: string) {
  const sealer = createSealer();
  const keys = new Map<string, string>();
  const keyRoute = linkRoute(keyName, z.strictObject({}), z.object({ key: z.string() }));
  link.handle(keyRoute, async () => ({ key: sealer.publicKey }));

  async function keyOf(deviceId: string): Promise<string> {
    const known = keys.get(deviceId);
    if (known) return known;
    const { key } = await link.call(deviceId, keyRoute, {}, { timeoutMs: 10_000 });
    keys.set(deviceId, key);
    return key;
  }

  return {
    async sealedFor<Answer>(deviceId: string, value: unknown, send: (call: SealedCall) => Promise<Answer>): Promise<Answer> {
      const known = keys.has(deviceId);
      const sealed = async () => send({ key: sealer.publicKey, sealed: sealer.seal(value, await keyOf(deviceId)) });
      try {
        return await sealed();
      } catch (error) {
        if (!known || !deviceHasANewKey(error)) throw error;
        keys.delete(deviceId);
        return sealed();
      }
    },
    open({ key, sealed }: SealedCall): unknown {
      try {
        return sealer.open(sealed, key);
      } catch {
        throw new DeviceLinkError(SEALED_WITH_ANOTHER_KEY, "The call was not sealed for this device.");
      }
    },
  };
}
