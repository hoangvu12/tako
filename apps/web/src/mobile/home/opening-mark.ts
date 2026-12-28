export function releasePressed() {
  for (const held of document.querySelectorAll<HTMLElement>("[data-opening]")) delete held.dataset.opening;
}

export function holdPressed(el: HTMLElement) {
  releasePressed();
  el.dataset.opening = "";
}
