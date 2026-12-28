export function pressEscape(): void {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

export function pressBesideWindow(): void {
  const scrim = [...document.querySelectorAll("[data-modal-scrim]")].at(-1)!;
  for (const type of ["pointerdown", "pointerup"]) {
    scrim.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "mouse", button: 0 }));
  }
}
