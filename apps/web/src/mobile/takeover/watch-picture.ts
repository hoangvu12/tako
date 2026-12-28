export function watchPicture(pad: HTMLElement, picture: HTMLElement, onChange: () => void): () => void {
  let observedCanvas: HTMLCanvasElement | null = null;
  const resizeObserver = new ResizeObserver(onChange);
  resizeObserver.observe(pad);
  resizeObserver.observe(picture);
  const syncCanvasObserver = () => {
    const nextCanvas = picture.querySelector("canvas");
    if (nextCanvas === observedCanvas) return;
    if (observedCanvas) resizeObserver.unobserve(observedCanvas);
    observedCanvas = nextCanvas;
    if (observedCanvas) resizeObserver.observe(observedCanvas);
  };
  syncCanvasObserver();

  const mutationObserver = new MutationObserver(() => {
    syncCanvasObserver();
    onChange();
  });
  mutationObserver.observe(picture, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["width", "height"],
  });

  const vv = window.visualViewport;
  vv?.addEventListener("resize", onChange);
  vv?.addEventListener("scroll", onChange);
  window.addEventListener("resize", onChange);
  window.addEventListener("orientationchange", onChange);
  // noVNC 1.7's screen div is overflow:auto, so its canvas can scroll without resizing.
  picture.addEventListener("scroll", onChange, true);

  return () => {
    vv?.removeEventListener("resize", onChange);
    vv?.removeEventListener("scroll", onChange);
    window.removeEventListener("resize", onChange);
    window.removeEventListener("orientationchange", onChange);
    picture.removeEventListener("scroll", onChange, true);
    resizeObserver.disconnect();
    mutationObserver.disconnect();
  };
}
