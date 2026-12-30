import type { VoiceLicence } from "../../../../../../../packages/shared/voice-licences";
import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { TextLink } from "@/components/atoms/TextButton";
import { Dialog } from "@/components/molecules/Dialog";

export function ModelLicense({ model, license: { lines, links }, onClose }: { model: string; license: VoiceLicence; onClose(): void }) {
  return (
    <Dialog title={t("voice.files.licenseOf", { model })} onClose={onClose} alwaysOnFooter={<Button onClick={onClose}>{t("common.done")}</Button>} data-voice-license="">
      <div lang="en" className="flex flex-col gap-2.5 px-2.5 text-body text-ink-secondary drawer:px-1 drawer:text-lead">
        {lines.map((line) => <p key={line} className="m-0 break-words text-pretty">{line}</p>)}
        <span className="flex flex-col items-start gap-1.5">{links.map(({ name, url }) => <TextLink key={url} look="accent" href={url} target="_blank" rel="noreferrer" opensOutside>{name}</TextLink>)}</span>
      </div>
    </Dialog>
  );
}
