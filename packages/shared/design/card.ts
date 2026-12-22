import type { DesignPictureFile } from "./design.ts";

/** A Design in the chat (message kind "design"). It never carries the Design: a client fetches it to draw or open it. */
export interface DesignCardPayload {
  v: 1;
  botId: string;
  designId: string;
  name: string;
  /** The latest revision this job made. */
  revision: number;
  /** The Screens this job touched, in Canvas order. */
  screens: Array<{ id: string; name: string }>;
  state: "working" | "done" | "stopped";
  /** The server's picture of those Screens: the latest while working, the final one afterwards. */
  picture?: DesignPictureFile;
}

export const cardPictureFile = (messageId: string, revision: number): string => `${messageId}-${revision}.png`;
export const hasItsLastPicture = ({ picture, revision }: DesignCardPayload): boolean => picture?.file.endsWith(cardPictureFile("", revision)) ?? false;
