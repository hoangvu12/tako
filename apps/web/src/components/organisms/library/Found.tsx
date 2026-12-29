export function Found({ name, words }: { name: string; words: string }) {
  const at = words ? name.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return name;
  return <>{name.slice(0, at)}<mark className="rounded-[3px] bg-warning/30 text-ink">{name.slice(at, at + words.length)}</mark>{name.slice(at + words.length)}</>;
}
