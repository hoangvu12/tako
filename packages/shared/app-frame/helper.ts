// Injected into a bot's page after the CSP meta: theme variables with light and dark defaults, and
// `window.tako`, a minimal MCP Apps View on the same bridge as @modelcontextprotocol/ext-apps `App`:
//
//   window.tako = {
//     send(text): Promise<void>,        // ui/message
//     open(url): Promise<void>,         // ui/open-link
//     setContext(text): Promise<void>,  // ui/update-model-context
//     theme: "light" | "dark",
//   }
//
// A page pasted from an SDK build runs its own App beside this one: the helper's request ids are strings
// ("tako:1"), never the SDK's numeric ones, and it answers no host request but teardown, so it never
// races the SDK's answer.
import { APP_PROTOCOL_VERSION } from "../app.ts";
import { VEGA_CATEGORY_RANGE } from "../vega-config.ts";
import pageTheme from "./page-theme.json" with { type: "json" };
import { ESCAPE_METHOD, LOOK_METHOD } from "./page-signals.ts";
import { PAGE_HEIGHT } from "./page-height.ts";
import { pageVariables, skinTokens } from "./theme.ts";

const LIGHT = pageVariables((token) => skinTokens("grok")[token]), DARK = pageVariables((token) => skinTokens("grok-dark")[token]);
const BUTTONS = ":where(button,input:is([type=button],[type=submit],[type=reset]))";
const FIELDS = ":where(select,textarea,input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=image],[type=button],[type=submit],[type=reset]))";
const fill = (percent: number) => `background-color:color-mix(in srgb,currentColor ${percent}%,transparent)`;

const SHOWN = "of :not(script,style,link,template)", FIRST = `:nth-child(1 ${SHOWN})`, LAST = `:nth-last-child(1 ${SHOWN})`;

export const APP_THEME_STYLE = [
  pageTheme.fontFaces,
  ":root{color-scheme:light dark;",
  ...Object.entries(LIGHT).flatMap(([name, light]) => light === DARK[name] ? [`${name}:${light};`] : name.startsWith("--color-") ? [`${name}:light-dark(${light},${DARK[name]});`] : []),
  "--color-accent:var(--color-ring-info);",
  "--color-accent-ink:oklch(from var(--color-accent) clamp(0,(.71 - l)*infinity,1) 0 0);",
  ...VEGA_CATEGORY_RANGE.slice(0, 6).map((color, index) => `--color-chart-${index + 1}:${color};`),
  "}@layer tako{",
  "body{margin:0;color:var(--color-text-primary);font:14px/1.5 var(--font-sans);accent-color:var(--color-text-info)}",
  `body>${FIRST},body>${FIRST}>${FIRST}{margin-top:0}body>${LAST},body>${LAST}>${LAST}{margin-bottom:0}`,
  "a{color:var(--color-text-info)}",
  ":root[data-fits]{overflow-y:hidden!important}:root[data-fits],:root[data-fits]>body{min-height:0!important}",
  ":focus-visible{outline-offset:-2px}",
  "::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{border:3px solid transparent;border-radius:9999px;background-clip:padding-box;background-color:var(--color-border-primary)}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}",
  "code,kbd,pre,samp{font-family:var(--font-mono)}",
  ":where(button,input,select,textarea){font:inherit;color:inherit}",
  "*,::before,::after{box-sizing:border-box}",
  "input[type=range]{margin:0}",
  `${BUTTONS},::file-selector-button{padding:4px 12px;border-radius:9999px;${fill(6)}}`,
  `${FIELDS}{padding:0 10px;border-radius:10px;${fill(8)}}`,
  `${BUTTONS},${FIELDS},::file-selector-button{min-height:32px;border:0}`,
  "::file-selector-button{margin-inline-end:10px;font:inherit;color:inherit}",
  "textarea{padding-block:7px}",
  `${BUTTONS}:disabled,${FIELDS}:disabled{opacity:.5}`,
  `@media (hover:hover){${BUTTONS}:enabled:hover{${fill(10)}}}`,
  `${BUTTONS}:enabled:active{${fill(14)}}`,
  `@media (pointer:coarse){${BUTTONS},${FIELDS},::file-selector-button{min-height:44px}${FIELDS}{font-size:16px}textarea{padding-block:10px}}`,
  "}",
].join("");

/** Plain ES2017 with no imports: it runs as written in every browser engine the apps ship in. */
export const APP_HELPER_SOURCE = `(function () {
  "use strict";
  var parent = window.parent;
  if (!parent || parent === window) return;
  var root = document.documentElement;
  var seq = 0;
  var pending = {};
  var post = function (message) { parent.postMessage(message, { targetOrigin: "*", includeUserActivation: true }); };
  var request = function (method, params) {
    return new Promise(function (resolve, reject) {
      var id = "tako:" + (++seq);
      pending[id] = { resolve: resolve, reject: reject };
      post({ jsonrpc: "2.0", id: id, method: method, params: params });
    });
  };
  var notify = function (method, params) { post({ jsonrpc: "2.0", method: method, params: params || {} }); };
  var api = { theme: "light" };
  var apply = function (context) {
    if (!context || typeof context !== "object") return;
    if (context.theme === "light" || context.theme === "dark") {
      api.theme = context.theme;
      root.style.colorScheme = context.theme;
      root.setAttribute("data-theme", context.theme);
    }
    var vars = context.styles && context.styles.variables;
    if (vars && typeof vars === "object") {
      Object.keys(vars).forEach(function (key) {
        if (key.indexOf("--") === 0 && typeof vars[key] === "string") root.style.setProperty(key, vars[key]);
      });
    }
    window.dispatchEvent(new CustomEvent("tako:theme"));
  };
  window.addEventListener("message", function (event) {
    if (event.source !== parent) return;
    var message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.method === undefined) {
      var waiting = typeof message.id === "string" ? pending[message.id] : undefined;
      if (!waiting) return;
      delete pending[message.id];
      if (message.error) waiting.reject(new Error(String(message.error.message || "The host refused this.")));
      else waiting.resolve(message.result);
      return;
    }
    if (message.method === "ui/notifications/host-context-changed") apply(message.params);
    else if (message.method === "ui/resource-teardown" && message.id !== undefined) post({ jsonrpc: "2.0", id: message.id, result: {} });
  });
  // The page's own height, not the frame's: many pages pin html or body to
  // the viewport (height: 100vh, min-height: 100vh) and centre their content
  // in it, which in a frame that sizes to its content only ever reports the
  // frame's current height while the content spills out above and below.
  // Both are freed for the measurement and put back before the next paint.
  var measure = function () {
    var body = document.body;
    var boxes = body ? [root, body] : [root];
    root.removeAttribute("data-fits");
    var isCutOff = boxes.some(function (box) { return /^(hidden|clip)$/.test(getComputedStyle(box).overflowY); });
    var saved = boxes.map(function (box) { return box.getAttribute("style"); });
    boxes.forEach(function (box) {
      box.style.setProperty("height", "max-content", "important");
      box.style.setProperty("min-height", "0", "important");
      box.style.setProperty("max-height", "none", "important");
    });
    root.style.setProperty("overflow", "hidden", "important");
    if (body && getComputedStyle(body).position === "static") body.style.setProperty("position", "relative", "important");
    var top = root.getBoundingClientRect().top, height = root.getBoundingClientRect().height;
    if (body && !isCutOff) height = Math.max(height, body.getBoundingClientRect().top - top + body.scrollHeight);
    boxes.forEach(function (box, index) {
      if (saved[index] === null) box.removeAttribute("style"); else box.setAttribute("style", saved[index]);
    });
    var sidewaysBar = root.scrollWidth > root.clientWidth ? window.innerHeight - root.clientHeight : 0;
    return Math.ceil(height + sidewaysBar);
  };
  var corners = function (left, top, width, height) {
    return [[left + 2, top + 2], [left + width - 3, top + 2], [left + 2, top + height - 3], [left + width - 3, top + height - 3]];
  };
  var isDrawnToTheCorners = {
    img: function () { return true; },
    video: function () { return true; },
    svg: function (svg) {
      var box = svg.getBoundingClientRect();
      return corners(box.left, box.top, box.width, box.height).every(function (at) {
        var drawn = document.elementFromPoint(at[0], at[1]);
        return drawn && drawn !== svg && svg.contains(drawn);
      });
    },
    canvas: function (canvas) {
      if (canvas.width < 5 || canvas.height < 5) return false;
      var copy = document.createElement("canvas"), pen = copy.getContext("2d");
      copy.width = 4;
      copy.height = 1;
      corners(0, 0, canvas.width, canvas.height).forEach(function (at, index) { pen.drawImage(canvas, at[0], at[1], 1, 1, index, 0, 1, 1); });
      try { return pen.getImageData(0, 0, 4, 1).data.every(function (value, index) { return index % 4 !== 3 || value > 250; }); }
      catch (error) { return true; }
    }
  };
  var paints = function (element) {
    var style = getComputedStyle(element), isDrawn = isDrawnToTheCorners[element.tagName.toLowerCase()];
    return style.backgroundImage !== "none" || !/^(transparent|.*[,/] ?0\\))$/.test(style.backgroundColor) || Boolean(isDrawn && isDrawn(element));
  };
  var fills = function (element) {
    var box = element.getBoundingClientRect();
    return box.width >= window.innerWidth - 1 && box.height >= root.getBoundingClientRect().height - 1;
  };
  var hasOwnBackground = function () {
    if (paints(root)) return true;
    for (var element = document.body; element; ) {
      if (paints(element)) return true;
      var seen = Array.prototype.filter.call(element.children, function (child) { return child.getBoundingClientRect().height > 0; });
      element = seen.length === 1 && fills(seen[0]) ? seen[0] : null;
    }
    return false;
  };
  var saidOwn;
  var sayLook = function () {
    var own = hasOwnBackground();
    if (own !== saidOwn) { saidOwn = own; notify("${LOOK_METHOD}", { hasOwnBackground: own }); }
  };
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !event.isComposing) setTimeout(function () { if (!event.defaultPrevented) notify("${ESCAPE_METHOD}", {}); }, 0);
  });
  var watchSize = function () {
    var said = -1, measured = -1, frameWidth = window.innerWidth, frameHeight = window.innerHeight;
    var chases = 0, turns = 0, pause = 0, isProbing = false, isAtRest = false, isQueued = false, isFollowingAt = {};
    var later = typeof requestAnimationFrame === "function" ? requestAnimationFrame : function (fn) { return setTimeout(fn, 16); };
    var say = function (height) {
      if (height !== said) { said = height; notify("ui/notifications/size-changed", { height: height }); }
    };
    var sayFollowing = function () { notify("ui/notifications/size-changed", { height: ${PAGE_HEIGHT.followingWindow}, followsWindow: true }); };
    var endPause = function (from) {
      pause = 0;
      chases = 0;
      isProbing = measured === from;
      say(measured);
    };
    var look = function () {
      isQueued = false;
      sayLook();
      follow();
      root.toggleAttribute("data-fits", !isAtRest && window.innerHeight === said);
    };
    var follow = function () {
      if (isAtRest && window.innerWidth === frameWidth) return;
      var height = measure(), before = measured, frameGrew = window.innerHeight - frameHeight, isResized = window.innerWidth !== frameWidth;
      var grew = height - before;
      measured = height;
      frameWidth = window.innerWidth;
      frameHeight = window.innerHeight;
      if (before < 0) return say(height);
      if (isResized) {
        said = -1; chases = 0; turns = 0; isProbing = false;
        isAtRest = Boolean(isFollowingAt[frameWidth]);
        if (isAtRest) return sayFollowing();
      }
      else if (frameGrew) {
        var isChasing = frameGrew > 0 && grew >= frameGrew * 0.98;
        if (isChasing && isProbing) {
          isAtRest = isFollowingAt[frameWidth] = true;
          return sayFollowing();
        }
        chases = isChasing ? chases + 1 : 0;
        isProbing = false;
        turns = grew * frameGrew < 0 ? turns + 1 : grew ? turns : 0;
        isAtRest = turns === 4;
        if (isAtRest) return say(Math.max(height, before));
      }
      if (pause) return;
      if (chases >= 2) pause = setTimeout(endPause, 300, height);
      else say(height);
    };
    var report = function () {
      if (isQueued) return;
      isQueued = true;
      later(look);
    };
    if (typeof ResizeObserver === "function") {
      var observer = new ResizeObserver(report);
      observer.observe(root);
      if (document.body) observer.observe(document.body);
      else document.addEventListener("DOMContentLoaded", function () { if (document.body) observer.observe(document.body); });
    }
    window.addEventListener("load", function () {
      look();
      setTimeout(function () { later(sayLook); }, 500);
    });
    window.addEventListener("resize", report);
    var shownHeight = window.innerHeight;
    window.addEventListener("resize", function () {
      var isLower = window.innerHeight < shownHeight, field = document.activeElement;
      shownHeight = window.innerHeight;
      if (isLower && root.scrollHeight > shownHeight && field && field.matches("input, textarea, select, [contenteditable]")) field.scrollIntoView({ block: "nearest" });
    });
    report();
  };
  var ready = request("ui/initialize", {
    appInfo: { name: "tako-page", version: "1.0.0" },
    appCapabilities: {},
    protocolVersion: "${APP_PROTOCOL_VERSION}"
  }).then(function (result) {
    apply(result && result.hostContext);
    notify("ui/notifications/initialized");
    watchSize();
  });
  var checked = function (result) {
    if (result && result.isError) throw new Error("The host could not do that.");
  };
  api.send = function (text) {
    return ready.then(function () {
      return request("ui/message", { role: "user", content: [{ type: "text", text: String(text) }] });
    }).then(checked);
  };
  api.open = function (url) {
    return ready.then(function () { return request("ui/open-link", { url: String(url) }); }).then(checked);
  };
  api.setContext = function (text) {
    return ready.then(function () {
      return request("ui/update-model-context", { content: [{ type: "text", text: String(text) }] });
    }).then(function () {});
  };
  window.addEventListener("click", function (event) {
    var link = event.composedPath().find(function (node) { return /^(a|area)$/i.test(node.localName || ""); });
    var address = link && (link.getAttribute("href") ?? link.getAttribute("xlink:href"))?.trim();
    if (address == null || address[0] === "#" || /^(?!https?:)[a-z][a-z0-9+.-]*:/i.test(address)) return;
    var target = link.getAttribute("target");
    link.setAttribute("target", "_blank");
    setTimeout(function () {
      if (target === null) link.removeAttribute("target"); else link.setAttribute("target", target);
      if (event.defaultPrevented || !/^(https?:)?\\/\\//i.test(address)) return;
      api.open(new URL(address, "https://page.invalid").href).catch(function () {});
    }, 0);
  }, true);
  Object.defineProperty(window, "tako", { value: api, enumerable: true });
})();`;
