// A shell exporting TAKO_* leaks them into every child and import-time env snapshot.

export function isAmbientTakoKey(key: string): boolean {
  return key.startsWith("TAKO_");
}

export function stripTakoEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (!isAmbientTakoKey(key)) clean[key] = value;
  }
  return clean;
}

export function childEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...stripTakoEnv(process.env), ...overrides };
}
