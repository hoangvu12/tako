export function BringStatus({ line }: { line: string | null }) {
  if (!line) return null;
  return (
    <p role="status" aria-live="polite" data-bring-status="done"
      className="pointer-events-none fixed right-0 bottom-4 left-[var(--rail-beside,0px)] z-10 mx-auto flex w-fit max-w-[min(520px,calc(100%-32px))] items-center gap-2 rounded-[14px] bg-ink/[0.05] px-3 py-1.5 text-[12px] leading-4 text-ink-secondary">
      <span className="text-pretty">{line}</span>
    </p>
  );
}
