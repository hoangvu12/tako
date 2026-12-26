import { join } from "node:path";

import { ARRANGEMENTS, parseCrop } from "./layout.mjs";

const RAW_NAME = /^(?<slug>[a-z0-9][a-z0-9-]*)\.(?<state>[a-z0-9][a-z0-9-]*)\.raw\.png$/;
const FRAME_STATE = /^f(?<order>\d+)(?:-(?<label>[a-z0-9-]+))?$/;

/** The file a folder's framing options are read from. */
export const OPTIONS_FILE = "frame.json";

/** `<slug>.<state>.raw.png` split into its parts; null for any other file name. */
export function parseRawName(name) {
  const match = RAW_NAME.exec(name);
  if (!match) return null;
  const { slug, state } = match.groups;
  const frame = FRAME_STATE.exec(state);
  return frame
    ? { slug, state, frame: { order: Number(frame.groups.order), label: frame.groups.label?.replaceAll("-", " ") ?? "" } }
    : { slug, state, frame: null };
}

function framing(out, shotCount, given = {}) {
  const unknown = Object.keys(given).filter((key) => !["shots", "crop", "arrange", "labels", "frames", "hold", "fade"].includes(key));
  if (unknown.length) throw new Error(`${OPTIONS_FILE}: ${out} has unknown option ${unknown.join(", ")}`);
  const texts = given.crop === undefined ? [] : [given.crop].flat();
  if (texts.length > 1 && texts.length !== shotCount) throw new Error(`${OPTIONS_FILE}: ${out} needs one crop, or one per shot (${shotCount})`);
  const crops = Array.from({ length: shotCount }, (_, index) => {
    const text = texts.length > 1 ? texts[index] : texts[0];
    if (text === undefined || text === null) return null;
    const crop = parseCrop(text);
    if (!crop) throw new Error(`${OPTIONS_FILE}: ${out} has a crop that is not "x,y,width,height": ${text}`);
    return crop;
  });
  if (given.arrange !== undefined && !ARRANGEMENTS.includes(given.arrange)) {
    throw new Error(`${OPTIONS_FILE}: ${out} has an arrange that is not one of ${ARRANGEMENTS.join(", ")}`);
  }
  if (given.labels !== undefined && (!Array.isArray(given.labels) || given.labels.length !== shotCount)) {
    throw new Error(`${OPTIONS_FILE}: ${out} needs one label per shot (${shotCount})`);
  }
  if (given.shots !== undefined && given.shots.length !== shotCount) throw new Error(`${OPTIONS_FILE}: ${out} is made by the naming convention and takes no shots`);
  return { crops, ...(given.arrange ? { arrange: given.arrange } : {}), ...(given.labels ? { labels: given.labels.map(String) } : {}) };
}

function timing(out, given = {}) {
  const read = (key, min) => {
    if (given[key] === undefined) return {};
    if (!Number.isFinite(given[key]) || given[key] < min) throw new Error(`${OPTIONS_FILE}: ${out} needs a ${key} of at least ${min} milliseconds`);
    return { [`${key}Ms`]: given[key] };
  };
  return { ...read("hold", 20), ...read("fade", 0) };
}

function chosenFrames(out, frames, wanted) {
  if (wanted === undefined) return frames;
  const byName = new Map(frames.map((frame) => [frame.name, frame]));
  const missing = Array.isArray(wanted) ? wanted.filter((name) => !byName.has(name)) : [];
  if (!Array.isArray(wanted) || wanted.length < 2 || missing.length) {
    throw new Error(`${OPTIONS_FILE}: ${out} needs frames that list at least two of its numbered raw files${missing.length ? `, which do not include ${missing.join(", ")}` : ""}`);
  }
  return wanted.map((name) => byName.get(name));
}

export function planReframe(dir, names, options = {}) {
  const groups = new Map();
  for (const name of [...names].sort()) {
    const raw = parseRawName(name);
    if (!raw) continue;
    const entry = groups.get(raw.slug) ?? { stills: new Map(), frames: [] };
    groups.set(raw.slug, entry);
    if (raw.frame) entry.frames.push({ ...raw.frame, name, file: join(dir, name) });
    else entry.stills.set(raw.state, { file: join(dir, name), out: `${raw.slug}.${raw.state}.png` });
  }
  const jobs = [];
  const add = (kind, out, shots, labels) => {
    const given = options[out] ?? {};
    const animated = kind === "animation";
    const misplaced = ["frames", "hold", "fade"].filter((key) => !animated && given[key] !== undefined);
    if (misplaced.length) throw new Error(`${OPTIONS_FILE}: ${out} is a still and takes no ${misplaced.join(", ")}`);
    const { frames: _frames, hold: _hold, fade: _fade, ...shared } = given;
    jobs.push({ kind, shots, labels, out: join(dir, out), ...framing(out, shots.length, shared), ...(animated ? timing(out, given) : {}) });
  };
  for (const [slug, { stills, frames }] of groups) {
    for (const still of stills.values()) add("still", still.out, [still.file], []);
    if (stills.has("before") && stills.has("after")) {
      add("still", `${slug}.before-after.png`, [stills.get("before").file, stills.get("after").file], ["before", "after"]);
    }
    if (frames.length >= 2) {
      frames.sort((a, b) => a.order - b.order);
      const gif = `${slug}.gif`;
      const shown = chosenFrames(gif, frames, options[gif]?.frames);
      add("animation", gif, shown.map((frame) => frame.file), shown.some((frame) => frame.label) ? shown.map((frame) => frame.label) : []);
    }
  }
  const made = new Set(jobs.map((job) => job.out));
  const extra = Object.keys(options).filter((out) => !made.has(join(dir, out)));
  const stray = extra.filter((out) => !Array.isArray(options[out]?.shots) || !options[out].shots.length);
  if (stray.length) throw new Error(`${OPTIONS_FILE} names files this folder does not yield: ${stray.join(", ")}`);
  for (const out of extra) {
    const { shots } = options[out];
    const missing = shots.filter((shot) => !names.includes(shot));
    if (!out.endsWith(".png") || missing.length) throw new Error(`${OPTIONS_FILE}: ${out} must be a .png made from raw files in the folder${missing.length ? `, which has no ${missing.join(", ")}` : ""}`);
    add("still", out, shots.map((shot) => join(dir, shot)), []);
  }
  return jobs;
}
