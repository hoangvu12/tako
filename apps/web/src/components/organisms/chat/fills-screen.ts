export function fillsScreen(scroller: HTMLElement): boolean {
  const firstRow = scroller.querySelector("[data-message-row]");
  const aboveFirstRow = firstRow ? firstRow.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
  return scroller.scrollHeight - aboveFirstRow > scroller.clientHeight + 1;
}
