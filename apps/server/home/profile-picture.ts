import { z } from "zod";

import { attachmentExists, imageMimeOf, readAttachment, saveNamedAttachment } from "../attachments.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";

const pictureName = z.string().regex(/^[A-Za-z0-9-]+\.(?:png|jpg|gif|webp)$/u);
const pictureFile = linkRoute("profile-picture", z.object({ name: pictureName }), z.object({ picture: z.string().nullable() }));

export function profilePictures(link: Pick<DeviceLink, "devices" | "call" | "handle">): (url: string) => Promise<boolean> {
  link.handle(pictureFile, async ({ name }) => ({ picture: readAttachment(name)?.bytes.toString("base64") ?? null }));
  return async (url) => {
    const name = pictureName.safeParse(url.slice("/api/attachments/".length)).data;
    if (!name) return false;
    if (attachmentExists(name)) return true;
    for (const device of link.devices().filter((one) => !one.self && one.online)) {
      const { picture } = await link.call(device.id, pictureFile, { name }).catch(() => ({ picture: null }));
      const bytes = picture && Buffer.from(picture, "base64");
      if (!bytes || !imageMimeOf(bytes)) continue;
      await saveNamedAttachment(name, (async function* () { yield bytes; })(), bytes.length);
      return true;
    }
    return false;
  };
}
