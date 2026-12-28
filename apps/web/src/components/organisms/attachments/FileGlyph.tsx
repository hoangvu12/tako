function fileBand(name: string): string {
  const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
  if (ext === "pdf") return "#fb2b3e";
  if (["xls", "xlsx", "csv", "tsv", "numbers"].includes(ext)) return "#14c16f";
  if (["doc", "docx", "pages", "rtf", "txt", "md"].includes(ext)) return "#1e86fc";
  if (["ppt", "pptx", "key"].includes(ext)) return "#fd690f";
  if (["zip", "tar", "gz", "rar", "7z"].includes(ext)) return "#a06b39";
  return "rgb(28 28 28 / 0.24)";
}

export function FileGlyph({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="chat-file-glyph pointer-events-none relative flex h-10 w-8 shrink-0 flex-col overflow-hidden rounded-square bg-composer">
      <span className="mx-1 mt-1 h-1 rounded-[2px] bg-ink/[0.18]" />
      <span className="mx-1 mt-[3px] h-1 w-[11px] rounded-[2px] bg-ink/[0.18]" />
      <span className="mx-1 mt-[3px] h-1 w-[11px] rounded-[2px] bg-ink/[0.18]" />
      <span className="mt-auto h-3 w-full" style={{ backgroundColor: fileBand(name) }} />
    </span>
  );
}
