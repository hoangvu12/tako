const READ_OVER_THE_PAGE = ".ui-window, [popover]:not([aria-hidden])";

let windowsOpen = 0;
let hiddenBlocks: Element[] = [];

function hideAround(parent: Element) {
  for (const block of parent.children) {
    if (block.matches(READ_OVER_THE_PAGE) || block.hasAttribute("aria-hidden")) continue;
    if (block.querySelector(READ_OVER_THE_PAGE)) {
      hideAround(block);
    } else {
      block.setAttribute("aria-hidden", "true");
      hiddenBlocks.push(block);
    }
  }
}

export function hidePageFromReaders() {
  if (windowsOpen === 0) hideAround(document.body);
  windowsOpen += 1;
  return () => {
    windowsOpen -= 1;
    if (windowsOpen > 0) return;
    for (const block of hiddenBlocks) block.removeAttribute("aria-hidden");
    hiddenBlocks = [];
  };
}
