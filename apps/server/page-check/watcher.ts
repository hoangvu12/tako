import { FULL_SCREEN_BUTTON, FULL_SCREEN_CORNER } from "./seen.ts";

export const WATCHER_SOURCE = `(function () {
  "use strict";
  var parent = window.parent;
  if (window.innerWidth < 400) document.head.insertAdjacentHTML("beforeend", "<style>::-webkit-scrollbar{display:none}</style>");
  var say = function (fact) { parent.postMessage({ takoCheck: fact }, "*"); };
  var clip = function (value) { return String(value).replace(/\\s+/g, " ").trim().slice(0, 300); };
  window.addEventListener("error", function (event) {
    var from = event.target;
    if (from && from !== window && from.tagName) say({ kind: "load", url: clip(from.currentSrc || from.src || from.href || from.tagName.toLowerCase()) });
    else say({ kind: "script", text: clip(event.message), line: event.filename === "about:srcdoc" ? event.lineno : 0, file: event.filename });
  }, true);
  window.addEventListener("unhandledrejection", function (event) {
    say({ kind: "script", text: clip(event.reason && event.reason.message || event.reason), line: 0 });
  });
  document.addEventListener("securitypolicyviolation", function (event) {
    say({ kind: "blocked", url: clip(event.blockedURI), rule: event.effectiveDirective });
  });
  var consoleError = console.error;
  console.error = function () {
    say({ kind: "console", text: clip(Array.prototype.map.call(arguments, function (one) { return one && one.message || one; }).join(" ")) });
    return consoleError.apply(console, arguments);
  };
  var name = function (element) {
    var words = clip(element.textContent).slice(0, 40);
    return "<" + element.tagName.toLowerCase() + (element.id ? " id=" + element.id : "") + ">" + (words ? " \\u201c" + words + "\\u201d" : "");
  };
  var tooWide = function () {
    var room = document.documentElement.clientWidth, found = [];
    var scrolls = function (element) {
      for (var up = element.parentElement; up && up !== document.documentElement; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true;
      return /hidden|clip/.test(getComputedStyle(document.documentElement).overflowX);
    };
    Array.prototype.forEach.call(document.body ? document.body.querySelectorAll("*") : [], function (element) {
      if (found.length >= 3 || found.some(function (one) { return one.element.contains(element); })) return;
      var box = element.getBoundingClientRect();
      if (box.width && box.right > room + 1 && getComputedStyle(element).visibility !== "hidden" && !scrolls(element)) found.push({ element: element, over: Math.ceil(box.right - room) });
    });
    var out = found.map(function (one) { return { what: name(one.element), over: one.over }; });
    var isCut = [document.documentElement, document.body].some(function (one) { return one && /hidden|clip/.test(getComputedStyle(one).overflowX); });
    var over = isCut ? 0 : document.documentElement.scrollWidth - room;
    return out.length || over <= 1 ? out : [{ what: "something in it", over: over }];
  };
  var underFullScreen = function () {
    var edge = document.documentElement.clientWidth - ${FULL_SCREEN_CORNER};
    var found = Array.prototype.find.call(document.querySelectorAll("a[href],button,input,select,textarea,summary,[role=button],[onclick]"), function (element) {
      var box = element.getBoundingClientRect();
      return box.width && box.height && box.right > edge && box.top + window.scrollY < ${FULL_SCREEN_CORNER} && getComputedStyle(element).visibility !== "hidden";
    });
    return found ? name(found) : "";
  };
  var wordsUnderFullScreen = function () {
    if (window.innerWidth >= 400) return "";
    var radius = ${FULL_SCREEN_BUTTON / 2}, down = ${FULL_SCREEN_CORNER} - radius, across = document.documentElement.clientWidth - down;
    var away = function (from, to, center) { return from > to ? Infinity : Math.max(from - center, center - to, 0); };
    var texts = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT), range = document.createRange();
    var visibleEnd = function (element) {
      for (var end = Infinity; element; element = element.parentElement) if (getComputedStyle(element).overflowX !== "visible") end = Math.min(end, element.getBoundingClientRect().right);
      return end;
    };
    while (texts.nextNode()) {
      var text = texts.currentNode, holder = text.parentElement;
      if (!text.data.trim()) continue;
      range.selectNodeContents(text);
      var isUnder = Array.prototype.some.call(range.getClientRects(), function (box) {
        var beside = away(box.left, Math.min(box.right, visibleEnd(holder)), across), above = away(box.top + window.scrollY, box.bottom + window.scrollY, down);
        return Math.hypot(beside, above) < radius;
      });
      if (isUnder && holder.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return clip(text.data).slice(0, 40);
    }
    return "";
  };
  window.addEventListener("message", function (event) {
    if (event.source !== parent || !event.data || event.data.takoAsk !== true) return;
    var root = document.getElementById("tako-root"), problem = document.querySelector("[data-page-problem]");
    say({ kind: "state",
      done: document.readyState === "complete" && document.fonts.status === "loaded" && Boolean(!root || root.childElementCount || problem),
      problem: problem ? clip(problem.innerText) : "", tooWide: tooWide(), underFullScreen: underFullScreen(), wordsUnderFullScreen: wordsUnderFullScreen() });
  });
})();`;
