export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      {[0, 1, 2].map((key) => (
        <div key={key} aria-hidden className="flex min-h-[84px] items-center gap-3 px-4 py-3">
          <span className="size-7 shrink-0 rounded-full bg-ink/[0.06]" />
          <span className="flex-1 space-y-2">
            <span className="block h-4 w-2/5 rounded-full bg-ink/[0.06]" />
            <span className="block h-3 w-3/5 rounded-full bg-ink/[0.05]" />
          </span>
        </div>
      ))}
    </div>
  );
}
