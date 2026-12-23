export const stepIndex = (at: number, by: 1 | -1, count: number): number => (at + by + count) % count;
