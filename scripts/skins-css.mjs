export function declarations(body) {
  const tokens = {};
  for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[name] = value.trim();
  }
  return tokens;
}

/** The `@theme` defaults plus the bare `:root` block: a skin that does not
 * redefine one of these still ships it, so it is measured. */
function parseBase(source) {
  const base = {};
  for (const [, body] of source.matchAll(/(?:@theme|:root)\s*\{([^}]*)\}/g)) {
    Object.assign(base, declarations(body));
  }
  return base;
}

/** Every `[data-skin="x"] { … }` block, as id → {token: value}, over the
 * inherited base so a skin is measured as it actually renders. A skin with
 * several blocks gets all of them, in source order, as the cascade does. */
export function parseSkins(source) {
  const { desktop, phone } = splitPhone(source);
  const base = parseBase(desktop);
  const skins = new Map();
  for (const [, id, body] of desktop.matchAll(/\[data-skin="([a-z-]+)"\]\s*\{([^}]*)\}/g)) {
    skins.set(id, { ...(skins.get(id) ?? base), ...declarations(body) });
  }
  // The phone block re-declares some tokens of a skin under a width query, so
  // that skin is measured twice: as it renders on desktop and as "<id> (phone)".
  for (const [, id, body] of phone.matchAll(/\[data-skin="([a-z-]+)"\]\)?\s*\{([^}]*)\}/g)) {
    skins.set(`${id} (phone)`, { ...skins.get(id), ...declarations(body) });
  }
  return skins;
}

/** The `@media (max-width: 767.98px) { … }` block that re-declares skin tokens,
 * cut out of the source so its skin selectors are not mistaken for a second
 * definition of the skin. Other blocks under the same query hold layout only. */
function splitPhone(source) {
  for (const { index: start } of source.matchAll(/@media \(max-width: 767\.98px\)\s*\{/g)) {
    let depth = 0;
    let end = source.indexOf("{", start);
    for (let i = end; i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}" && --depth === 0) {
        end = i + 1;
        break;
      }
    }
    const phone = source.slice(start, end);
    if (phone.includes("[data-skin=")) return { desktop: source.slice(0, start) + source.slice(end), phone };
  }
  return { desktop: source, phone: "" };
}

/** A token's value with every var() replaced by the token it names, as the skin renders it. */
export function resolve(value, tokens, depth = 0) {
  if (depth > 8) return value;
  return value.replace(/var\((--[\w-]+)(?:,\s*([^()]+))?\)/g, (_, name, fallback) => resolve(tokens[name] ?? fallback ?? "", tokens, depth + 1));
}
