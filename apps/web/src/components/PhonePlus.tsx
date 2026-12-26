import type { ComponentProps } from "react";

import { ComposerPlusMenu } from "./ComposerPlusMenu";

type PhonePlusProps = Pick<ComponentProps<typeof ComposerPlusMenu>, "onAttach" | "attachChoices">;

/** The phone composer's round +: the photo library, the camera and Files. */
export function PhonePlus(props: PhonePlusProps) {
  return <ComposerPlusMenu {...props} circle />;
}
