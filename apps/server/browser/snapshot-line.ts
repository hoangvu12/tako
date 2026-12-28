export interface SnapshotLine { indent: number; role: string; name: string; ref?: string | undefined }

const LINE = /^([ \t]*)- ([^\s"[\]]+)(?: ("(?:[^"\\]|\\.)*"))?(?: \[(?:[^\]"]*, )?ref=(e\d+)[,\]])?/u;

function unquoted(quoted: string): string {
  try { return JSON.parse(quoted) as string; } catch { return quoted.slice(1, -1); }
}

export function snapshotLines(snapshot: string): SnapshotLine[] {
  return snapshot.split("\n").flatMap((line) => {
    const [, indent, role, name, ref] = LINE.exec(line) ?? [];
    return role ? [{ indent: indent!.length, role, name: name ? unquoted(name) : "", ref }] : [];
  });
}
