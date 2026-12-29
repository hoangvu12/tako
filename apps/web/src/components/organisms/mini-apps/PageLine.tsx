import { useEffect, useState } from "react";
import { Notice } from "@/components/molecules/Notice";
import { t } from "@/lib/i18n";

const PATIENCE_MS = 400;

function Opening({ title }: { title: string }) {
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  return <div className={isSlow ? undefined : "invisible"}><Notice isWorking>{t("chat.preview.opening", { title })}</Notice></div>;
}

export function PageLine({ title, state, onOpen }: { title: string } & ({ state: "unavailable"; onOpen?: () => void } | { state: "loading" | "closed" | "offline"; onOpen: () => void })) {
  switch (state) {
    case "loading": return <Opening title={title} />;
    case "closed": return <Notice icon="browser" actions={[{ label: t("computer.open"), onClick: onOpen }]}><span className="text-ink">{title}</span></Notice>;
    case "offline": return <Notice icon="exclamation-circle" actions={[{ label: t("app.strip.retry"), onClick: onOpen }]}>{t("chat.preview.notLoaded", { title })}</Notice>;
    case "unavailable": return <Notice tone="danger">{t("chat.preview.notShown", { title })}</Notice>;
  }
}
