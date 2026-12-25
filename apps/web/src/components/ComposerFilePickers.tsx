// The composer's hidden file pickers. A phone or touch screen gets two more, so its + offers the photo library and the
// camera beside Files (an idea from Threebot, MIT); a desktop keeps the one picker.
import { useRef, type FC, type InputHTMLAttributes, type RefObject } from "react";

import type { AttachNotice } from "@/lib/intake-files";
import { t } from "@/lib/i18n";
import { CARD_ACTION, ChatErrorCard } from "./ChatErrorBanner";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";

/** A phone-width window or a touch-first screen. */
export const TOUCH_ATTACH = `${PHONE_LAYOUT}, (hover: none) and (pointer: coarse)`;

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
        // reset so picking the same file again still fires onChange
        event.target.value = "";
      }}
      {...props}
    />
  );
  return {
    inputs: <>
      {picker(files, { multiple: true })}
      {touch && picker(photos, { multiple: true, accept: "image/*,video/*", "data-picker": "photos" } as InputHTMLAttributes<HTMLInputElement>)}
      {touch && picker(camera, { accept: "image/*", capture: "environment", "data-picker": "camera" } as InputHTMLAttributes<HTMLInputElement>)}
    </>,
    files: () => files.current?.click(),
    choices: touch ? {
      photos: () => photos.current?.click(),
      camera: () => camera.current?.click(),
    } satisfies AttachChoices : undefined,
    problem: null,
  };
}

export const PickProblemCard: FC<{ pickers: unknown }> = () => null;

/** What an attach left out (a title, the files and why, and a way to pick again), or only news such as a photo sent as a
 * file. */
export function AttachNoticeCard({ notice, onDismiss, onPick }: { notice: AttachNotice; onDismiss: () => void; onPick: () => void }) {
  const problem = notice.tone === "warning";
  return (
    <div className="pointer-events-auto mb-2 w-full" data-attach-notice={notice.tone}>
      <ChatErrorCard tone={notice.tone} title={t(problem ? "composer.attach.noticeTitle" : "composer.attach.noticeInfoTitle")} onDismiss={onDismiss}
        actions={problem ? <button type="button" className={CARD_ACTION} onClick={onPick}>{t("composer.attach.chooseFiles")}</button> : undefined}>
        <p dir="auto" className="text-ink-secondary">{notice.text}</p>
      </ChatErrorCard>
    </div>
  );
}
