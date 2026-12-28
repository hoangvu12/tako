import { FilePreviewContent } from "@/components/organisms/attachments/HtmlFilePreview";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";

export function FileTab({ tab: { threadId, messageId, path, name } }: { tab: TabOf<"file"> }) {
  return (
    <div data-file-tab className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-1">
      <FilePreviewContent path={path} name={name} message={{ threadId, messageId }} />
    </div>
  );
}
