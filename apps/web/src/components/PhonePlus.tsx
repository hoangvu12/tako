import type { ComponentProps } from "react";

import { Mic } from "../icons";
import { ComposerPlusMenu } from "./ComposerPlusMenu";

type PhonePlusProps = Pick<ComponentProps<typeof ComposerPlusMenu>, "onAttach" | "attachChoices">;

/** The phone composer's round +: the photo library, the camera and Files. */
export function PhonePlus(props: PhonePlusProps) {
  return <ComposerPlusMenu {...props} circle />;
}

export function PhoneMicGhost() {
  return (
    <span aria-hidden="true" data-composer-mic-ghost="" className="composer-mic-out pointer-events-none absolute inset-y-0 my-auto flex size-8 items-center justify-center rounded-full">
      <Mic size={16} strokeWidth={1.75} absoluteStrokeWidth className="[&_rect]:fill-current" />
    </span>
  );
}
