// The photo library and the camera beside Files: an idea from Threebot (MIT).
import { useEffect, useEffectEvent, useRef, useState, type InputHTMLAttributes, type RefObject } from "react";

import { FILE_MAX_BYTES } from "@/lib/composer-attachments";
import type { AttachNotice } from "@/lib/intake-files";
import { t } from "@/lib/i18n";
import { nativeAttach, onAttachToComposer, PickProblem } from "@/lib/native-attach";
import { Notice } from "@/components/molecules/Notice";
import { PHONE_LAYOUT, TOUCH_ONLY, useMediaQuery } from "@/lib/use-media-query";

const TOUCH_ATTACH = `${PHONE_LAYOUT}, ${TOUCH_ONLY}`;

const forgetPickSoTheSameFileCanBePickedAgain = (input: HTMLInputElement) => { input.value = ""; };

export interface AttachChoices { photos: () => void; camera: () => void }

export function useComposerFilePickers(onPick: (files: ArrayLike<File> | null) => void) {
  const takeOffered = useEffectEvent(onPick);
  useEffect(() => onAttachToComposer((files) => takeOffered(files)), []);
  const native = nativeAttach();
  const files = useRef<HTMLInputElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const touch = useMediaQuery(TOUCH_ATTACH);
  const [problem, setProblem] = useState<{ cause: PickProblem; pickAgain: () => void } | null>(null);
  const pickNative = (pick: () => Promise<File[]>) => {
    setProblem(null);
    void pick().then(onPick, (cause: unknown) => {
      if (!(cause instanceof PickProblem)) return;
      if (cause.files.length) onPick(cause.files);
      setProblem({ cause, pickAgain: () => pickNative(pick) });
    });
  };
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
    files: native ? () => pickNative(() => native.files()) : () => files.current?.click(),
    choices: touch ? {
      photos: native ? () => pickNative(() => native.photos()) : () => photos.current?.click(),
      camera: native?.camera ? () => pickNative(() => native.camera!()) : () => camera.current?.click(),
    } satisfies AttachChoices : undefined,
    problem,
    dismissProblem: () => setProblem(null),
  };
}

export function PickProblemCard({ pickers: { problem, dismissProblem } }: { pickers: Pick<ReturnType<typeof useComposerFilePickers>, "problem" | "dismissProblem"> }) {
  if (!problem) return null;
  const { cause, pickAgain } = problem, tooLarge = cause.tooLarge.length > 0;
  return (
    <div className="pointer-events-auto mb-2 w-full">
      <Notice tone="danger" title={t(tooLarge ? "composer.attach.pickTooLargeTitle" : "composer.attach.pickFailedTitle")}
        onDismiss={dismissProblem}
        actions={[{ label: t(tooLarge ? "composer.attach.pickAgain" : "common.tryAgain"), onClick: pickAgain }]}>
        {tooLarge
          ? t("composer.attach.tooLarge", { name: cause.tooLarge.join(", "), mb: FILE_MAX_BYTES / (1024 * 1024) })
          : t("composer.attach.pickFailedBody")}
      </Notice>
    </div>
  );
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
