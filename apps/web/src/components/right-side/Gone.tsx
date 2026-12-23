export function Gone({ children }: { children: string }) {
  return <p role="status" className="m-auto px-6 text-center text-[13px] leading-[18px] text-ink-secondary">{children}</p>;
}
