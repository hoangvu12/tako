export const CLAUDE_MODEL_PROBE_ARGS: readonly string[] = [
  "--print", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
  "--strict-mcp-config", "--settings", JSON.stringify({ disableAllHooks: true, fastMode: true }),
];
