export const WRONG_TOUCHES = (scope: string) => `(async () => {
  const misses = [];
  const controls = [...document.querySelectorAll(${JSON.stringify(`${scope} :is(button, a[href], input:not([aria-hidden=true]), textarea)`)})].filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 8 && !el.closest("[inert]"));
  for (const el of controls) {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const { left, right, top, bottom } = el.getBoundingClientRect(), middle = [(left + right) / 2, (top + bottom) / 2];
    for (const [side, x, y] of [["left", left + 4, middle[1]], ["right", right - 4, middle[1]], ["top", middle[0], top + 4], ["bottom", middle[0], bottom - 4]]) {
      const hit = document.elementFromPoint(x, y)?.closest("button, a[href], input, textarea");
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) misses.push([el, hit].map((one) => one.getAttribute("aria-label") ?? one.textContent.trim().slice(0, 40) ?? one.tagName).join(", " + side + ": ") );
    }
  }
  return misses;
})()`;
