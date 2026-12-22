import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { PreviewImage } from "./AttachmentPreview";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";

interface ImageSet {
  show: (element: HTMLElement, image: PreviewImage) => () => void;
  open: (element: HTMLElement) => void;
}

const ImageSetContext = createContext<ImageSet | null>(null);

const readingOrder = ([a]: [HTMLElement, PreviewImage], [b]: [HTMLElement, PreviewImage]) =>
  a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;

export function MessageImageViewer({ children }: { children: ReactNode }) {
  const outer = useContext(ImageSetContext);
  return outer ? children : <ImageViewerRoot>{children}</ImageViewerRoot>;
}

function ImageViewerRoot({ children }: { children: ReactNode }) {
  const shown = useRef(new Map<HTMLElement, PreviewImage>());
  const viewing = useRef(false);
  const [opened, setOpened] = useState<HTMLElement | null>(null);
  const [version, setVersion] = useState(0);
  const set = useMemo<ImageSet>(() => ({
    show(element, image) {
      shown.current.set(element, image);
      if (viewing.current) setVersion((value) => value + 1);
      return () => {
        if (shown.current.get(element) !== image) return;
        shown.current.delete(element);
        if (viewing.current) setVersion((value) => value + 1);
      };
    },
    open(element) {
      if (!shown.current.has(element)) return;
      viewing.current = true;
      setOpened(element);
      setVersion((value) => value + 1);
    },
  }), []);
  const entries = useMemo(() => (opened ? [...shown.current].sort(readingOrder) : []), [opened, version]);
  const images = useMemo(() => entries.map(([, image]) => image), [entries]);
  const close = () => {
    viewing.current = false;
    setOpened(null);
  };
  return (
    <ImageSetContext.Provider value={set}>
      {children}
      {images.length > 0 && (
        <AttachmentPreviewDialog image={images[0]!} images={images} initialIndex={Math.max(0, entries.findIndex(([element]) => element === opened))} onClose={close} />
      )}
    </ImageSetContext.Provider>
  );
}

export function useViewerImage<T extends HTMLElement>(image: PreviewImage | null): { ref: RefObject<T | null>; open: () => void } {
  const set = useContext(ImageSetContext);
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!set || !image || !ref.current) return;
    return set.show(ref.current, image);
  }, [set, image]);
  return { ref, open: () => { if (ref.current) set?.open(ref.current); } };
}
