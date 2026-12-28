export const downloadMegabytes = (bytes: number): number => Math.max(1, Math.round(bytes / 1_000_000));
