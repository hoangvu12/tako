// Edit on a failed send is an idea from Threebot (MIT).
import type { FailedComposerSend } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { changeMarkedPicture, useMarksNotSent } from "@/lib/unsent-marks";
import { Notice } from "@/components/molecules/Notice";

export function ComposerFailedSends({ sends, onRetry, onEdit, onDismiss }: {
  sends: FailedComposerSend[];
  onRetry: (failed: FailedComposerSend) => void;
  onEdit: (failed: FailedComposerSend) => void;
  onDismiss: (failed: FailedComposerSend) => void;
}) {
  return sends.map((failed) => (
    <div key={failed.id} data-failed-send="" className="mb-2">
      <Notice
        tone="danger"
        title={<span className="block truncate">{t("composer.failed.notSent", { text: failed.text.trim() || t("composer.failed.attachment") })}</span>}
        onDismiss={() => onDismiss(failed)}
        actions={[
          { label: t("common.tryAgain"), onClick: () => onRetry(failed) },
          { label: t("composer.failed.edit"), "data-failed-edit": "", onClick: () => onEdit(failed) },
        ]}
      />
    </div>
  ));
}

export function ComposerMarksNotSent({ draftId }: { draftId: string }) {
  return useMarksNotSent(draftId).map(({ key, name }) => (
    <div key={key} data-failed-send="" className="mb-2">
      <Notice
        tone="danger"
        title={<span className="block truncate">{t("composer.failed.notSent", { text: name })}</span>}
        onDismiss={() => changeMarkedPicture(key, { notSent: null })}
      >
        {t("attach.markUp.notSent")}
      </Notice>
    </div>
  ));
}
