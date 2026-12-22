const TEXT_LIMIT = 10_000;
const share = (value) => (typeof value === "number" && value >= 0 && value <= 1 ? value.toFixed(6) : null);
const whole = (value, from, to) => (Number.isInteger(value) && value >= from && value <= to ? value : null);
const line = (...parts) => (parts.includes(null) ? null : parts.join(" "));

/** The control helper's line for one ScreenInput, or null for anything else. */
export function controlLine(input) {
  if (!input || typeof input !== "object") return null;
  if (Array.isArray(input.move)) return line("move", share(input.move[0]), share(input.move[1]));
  if ("button" in input && Array.isArray(input.at)) return line("button", whole(input.button, 0, 4), input.down === true ? 1 : 0, share(input.at[0]), share(input.at[1]));
  if (Array.isArray(input.wheel)) return line("wheel", whole(input.wheel[0], -12_000, 12_000), whole(input.wheel[1], -12_000, 12_000));
  if ("key" in input) return line("key", whole(input.key, 1, 254), input.down === true ? 1 : 0);
  if (typeof input.text === "string" && input.text && input.text.length <= TEXT_LIMIT) return line("text", Buffer.from(input.text, "utf8").toString("base64"));
  return null;
}
