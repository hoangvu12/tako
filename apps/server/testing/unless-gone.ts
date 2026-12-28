export function unlessGone<T>(read: () => T): T | undefined {
  try { return read(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
