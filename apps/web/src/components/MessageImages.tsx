import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { PreviewImage } from "./AttachmentPreview";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";

export interface ViewerImage extends PreviewImage {
  id?: string;
  messageId?: string;
}

interface Entry {
  element: HTMLElement;
  row: HTMLElement | null;
  image: ViewerImage;
}

interface ImageSet {
  show: (element: HTMLElement, image: ViewerImage) => () => void;
  open: (element: HTMLElement) => void;
  openFirst: (within: (element: HTMLElement) => boolean) => void;
}

const ImageSetContext = createContext<ImageSet | null>(null);

const before = (a: HTMLElement, b: HTMLElement) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;

export function MessageImageViewer({ children }: { children: ReactNode }) {
  const outer = useContext(ImageSetContext);
  return outer ? children : <ConversationImageViewer>{children}</ConversationImageViewer>;
}

export function WithheldImages({ children }: { children: ReactNode }) {
  return <ImageSetContext.Provider value={null}>{children}</ImageSetContext.Provider>;
}

export function ConversationImageViewer({ conversation, children }: { conversation?: string; children: ReactNode }) {
  const shown = useRef(new Map<HTMLElement, Entry>());
  const listed = useRef<Entry[]>([]);
  const [opened, setOpened] = useState<{ element: HTMLElement; conversation?: string } | null>(null);
  const [version, setVersion] = useState(0);
  const set = useMemo<ImageSet>(() => ({
    show(element, image) {
      const row = element.closest<HTMLElement>("[data-mid]");
      const entry = { element, row, image: { ...image, messageId: row?.dataset.mid } };
      shown.current.set(element, entry);
      setVersion((value) => value + 1);
      return () => {
        if (shown.current.get(element) !== entry) return;
        shown.current.delete(element);
        setVersion((value) => value + 1);
      };
    },
    open(element) {
      if (shown.current.has(element)) setOpened({ element, conversation });
    },
    openFirst(within) {
      const first = [...shown.current.keys()].filter(within).sort(before)[0];
      if (first) setOpened({ element: first, conversation });
    },
  }), [conversation]);
  const entries = useMemo(() => {
    if (!opened) return listed.current = [];
    const mounted = [...shown.current.values()].sort((a, b) => before(a.element, b.element));
    const mountedMessages = new Set(mounted.map(({ image }) => image.messageId));
    const unmounted = listed.current.filter(({ row, image }) => row && !row.isConnected && !mountedMessages.has(image.messageId));
    return listed.current = [...unmounted, ...mounted];
  }, [opened, version]);
  const images = useMemo(() => entries.map(({ image }) => image), [entries]);
  if (opened && (!images.length || opened.conversation !== conversation)) setOpened(null);
  const close = () => setOpened(null);
  return (
    <ImageSetContext.Provider value={set}>
      {children}
      {images.length > 0 && (
        <AttachmentPreviewDialog image={images[0]!} images={images} initialIndex={Math.max(0, entries.findIndex(({ element }) => element === opened?.element))} onClose={close} />
      )}
    </ImageSetContext.Provider>
  );
}

export function useViewerImage<T extends HTMLElement>(image: PreviewImage | null): { ref: RefObject<T | null>; open: () => void } {
  const set = useContext(ImageSetContext);
  const ref = useRef<T>(null);
  const id = useId();
  useEffect(() => {
    if (!set || !image || !ref.current) return;
    return set.show(ref.current, { ...image, id });
  }, [set, image, id]);
  return { ref, open: () => { if (ref.current) set?.open(ref.current); } };
}

export function useOpenFirstImage(): (within: (element: HTMLElement) => boolean) => void {
  const set = useContext(ImageSetContext);
  return (within) => set?.openFirst(within);
}
