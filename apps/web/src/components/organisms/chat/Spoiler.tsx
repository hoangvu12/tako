import { useState, type ReactNode } from "react";
import { Pressable } from "@/components/atoms/Pressable";
import { WithheldImages } from "@/components/organisms/attachments/MessageImages";
import { t } from "@/lib/i18n";

export function Spoiler({ children }: { children?: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  if (!revealed) {
    return (
      <span className="relative mx-px inline-block rounded px-1 py-px">
        <span
          aria-hidden="true"
          className="pointer-events-none select-none bg-raised text-transparent [&_*]:!text-transparent [&_a]:!no-underline"
        >
          <WithheldImages>{children}</WithheldImages>
        </span>
        <Pressable
          aria-label={t("chat.markdown.revealSpoiler")}
          title={t("chat.markdown.revealSpoiler")}
          onClick={() => setRevealed(true)}
          className="absolute inset-0 rounded bg-raised/90"
        />
      </span>
    );
  }
  return (
    <span className="mx-px inline rounded px-1 py-px text-label leading-relaxed text-ink underline decoration-dotted decoration-hairline underline-offset-2">
      {children}
      <Pressable
        aria-label={t("chat.markdown.hideSpoiler")}
        title={t("chat.markdown.hideSpoiler")}
        onClick={() => setRevealed(false)}
        className="ms-1 rounded px-0.5 text-[11px] text-ink-secondary hover:text-ink"
      >
        {t("engines.hide")}
      </Pressable>
    </span>
  );
}
