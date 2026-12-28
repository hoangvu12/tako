export const sameContent = <Plain>(before: Plain, after: Plain): boolean => JSON.stringify(before) === JSON.stringify(after);

export const sameFields = <Record extends object>(before: Record, after: Record): boolean => {
  const keys = Object.keys(before) as (keyof Record)[];
  return keys.length === Object.keys(after).length && keys.every((key) => Object.is(before[key], after[key]));
};
