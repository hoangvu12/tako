import { useContext, type ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";
import { LoadExternalButton, MarkdownImagePreview } from "@/components/organisms/attachments/MarkdownImagePreview";
import { needsExternalApproval, useExternalApproval } from "@/components/organisms/attachments/external-images";
import { ImageAlbum } from "@/components/organisms/attachments/ImageAlbum";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { knownImageSize } from "@/lib/image-cache";
import { markdownImageName, markdownImageOpenUrl } from "@/lib/markdown-image";
import { localFilePath } from "./markdown-addresses";
import { deliveredCopy, MessageScopeContext, type MessageScope } from "./message-scope";
import { Problem } from "@/components/molecules/Problem";

function markdownImageProps({ message, sourceStart, imageOffsets, delivered }: MessageScope, src: string, alt: unknown, openUrl: unknown, offset: number | undefined): ComponentProps<typeof MarkdownImagePreview> {
  const filePath = localFilePath(src) ?? undefined;
  const copy = filePath && deliveredCopy(delivered, filePath);
  return {
    size: knownImageSize(copy ?? filePath ?? src),
    src,
    name: markdownImageName(src, typeof alt === "string" ? alt : undefined),
    openUrl: markdownImageOpenUrl(typeof openUrl === "string" ? openUrl : src),
    filePath,
    message: filePath ? message : undefined,
    sourceOffset: offset === undefined ? undefined : sourceStart + (imageOffsets?.get(offset) ?? offset),
  };
}

export function MarkdownImage(props: ComponentProps<"img"> & ExtraProps) {
  const scope = useContext(MessageScopeContext);
  if (!props.src) {
    return <Problem at="sentence">{t("attach.imageUnavailable")}</Problem>;
  }
  return <MarkdownImagePreview {...markdownImageProps(scope, props.src, props.alt, (props as Record<string, unknown>)["data-open-url"], props.node?.position?.start.offset)} />;
}

function ImageUnavailable({ fills }: { fills: boolean }) {
  return <Problem at="sentence" className={cn(fills && "flex size-full items-center justify-center bg-inset px-3 text-center")}>{t("attach.imageUnavailable")}</Problem>;
}

export function MarkdownImageRun({ node }: ExtraProps) {
  const scope = useContext(MessageScopeContext);
  const approved = useExternalApproval();
  const pictures = (node?.children ?? []).flatMap((child) => child.type !== "element" ? [] : [{
    name: typeof child.properties.alt === "string" ? child.properties.alt : "",
    preview: typeof child.properties.src === "string" && child.properties.src
      ? markdownImageProps(scope, child.properties.src, child.properties.alt, child.properties["data-open-url"], child.position?.start.offset)
      : null,
  }]);
  const hidden = pictures.flatMap(({ preview }) => preview && needsExternalApproval(preview.src, preview.filePath, approved) ? [preview.src] : []);
  const album = pictures.length > 1;
  return (
    <div className={album ? "my-2 flex flex-col items-start gap-2" : undefined}>
      <ImageAlbum names={pictures.map(({ name, preview }) => preview?.name ?? name)} tile={(index, slot) => {
        const { preview } = pictures[index]!;
        return preview ? <MarkdownImagePreview {...preview} fillsTile={slot.fills} label={slot.label} /> : <ImageUnavailable fills={slot.fills} />;
      }} />
      {album && hidden.length > 0 && <LoadExternalButton sources={hidden} label={t("attach.loadImages")} />}
    </div>
  );
}
