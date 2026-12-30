// The photo library and the camera beside Files: an idea from Threebot (MIT).
import { useRef, type InputHTMLAttributes, type RefObject } from "react";

import type { AttachNotice } from "@/lib/intake-files";
import { t } from "@/lib/i18n";
import { Notice } from "@/components/molecules/Notice";
import { PHONE_LAYOUT, TOUCH_ONLY, useMediaQuery } from "@/lib/use-media-query";

const TOUCH_ATTACH = `${PHONE_LAYOUT}, ${TOUCH_ONLY}`;

const forgetPickSoTheSameFileCanBePickedAgain = (input: HTMLInputElement) => { input.value = ""; };

export interface AttachChoices { photos: () => void; camera: () => void }

export function useComposerFilePickers(onPick: (files: ArrayLike<File> | null) => void) {
  const files = useRef<HTMLInputElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const touch = useMediaQuery(TOUCH_ATTACH);
  const picker = (ref: RefObject<HTMLInputElement | null>, props: InputHTMLAttributes<HTMLInputElement>) => (
    <input
      ref={ref}
      type="file"
      className="hidden"
      onChange={(event) => {
        onPick(event.target.files);
        forgetPickSoTheSameFileCanBePickedAgain(event.target);
      }}
      {...props}
    />
  );
  return {
    inputs: <>
      {picker(files, { multiple: true })}
      {touch && picker(photos, { multiple: true, accept: "image/*,video/*" })}
      {touch && picker(camera, { accept: "image/*", capture: "environment" })}
    </>,
    files: () => files.current?.click(),
    choices: touch ? {
      photos: () => photos.current?.click(),
      camera: () => camera.current?.click(),
    } satisfies AttachChoices : undefined,
  };
}

export function AttachNoticeCard({ notice, onDismiss, onPick }: { notice: AttachNotice; onDismiss: () => void; onPick: () => void }) {
  const problem = notice.tone === "danger";
  return (
    <div className="pointer-events-auto mb-2 w-full" data-attach-notice={notice.tone}>
      <Notice tone={notice.tone} title={t(problem ? "composer.attach.noticeTitle" : "composer.attach.noticeInfoTitle")} onDismiss={onDismiss}
        actions={problem ? [{ label: t("composer.attach.chooseFiles"), onClick: onPick }] : []}>
        {notice.text}
      </Notice>
    </div>
  );
}
