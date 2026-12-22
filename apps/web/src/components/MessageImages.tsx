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
  failed: boolean;
}

interface ImageSet {
  show: (element: HTMLElement, image: ViewerImage, failed: boolean) => () => void;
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

function keepPlaces(listed: readonly Entry[], mounted: readonly Entry[], stays: (entry: Entry) => boolean): Entry[] {
  const next = [...mounted];
  const place = (element: HTMLElement) => next.findIndex((entry) => entry.element === element);
  let at = Math.max(0, next.findIndex(({ element }) => listed.some((entry) => entry.element === element)));
  for (const entry of listed) {
    const found = place(entry.element);
    if (found >= 0) at = found + 1;
    else if (stays(entry)) next.splice(at++, 0, entry);
  }
  return next;
}

export function ConversationImageViewer({ conversation, messages, children }: {
  conversation?: string;
  messages?: readonly { id: string }[];
  children: ReactNode;
}) {
  const shown = useRef(new Map<HTMLElement, Entry>());
  const listed = useRef<Entry[]>([]);
  const [opened, setOpened] = useState<{ element: HTMLElement; conversation?: string } | null>(null);
  const [onScreen, setOnScreen] = useState<string>();
  const [version, setVersion] = useState(0);
  const set = useMemo<ImageSet>(() => {
    const open = (element: HTMLElement) => {
      const entry = shown.current.get(element);
      if (!entry) return;
      setOpened({ element, conversation });
      setOnScreen(entry.image.id);
    };
    return {
      show(element, image, failed) {
        const row = element.closest<HTMLElement>("[data-mid]");
        const entry = { element, row, image: { ...image, messageId: row?.dataset.mid }, failed };
        shown.current.set(element, entry);
        setVersion((value) => value + 1);
        return () => {
          if (shown.current.get(element) !== entry) return;
          shown.current.delete(element);
          setVersion((value) => value + 1);
        };
      },
      open,
      openFirst(within) {
        const first = [...shown.current.values()].filter(({ element, failed }) => !failed && within(element)).map(({ element }) => element).sort(before)[0];
        if (first) open(first);
      },
    };
  }, [conversation]);
  const entries = useMemo(() => {
    if (!opened) return listed.current = [];
    const mounted = [...shown.current.values()]
      .filter(({ failed, image }) => !failed || image.id === onScreen)
      .sort((a, b) => before(a.element, b.element));
    const mountedMessages = new Set(mounted.map(({ image }) => image.messageId));
    const loadedMessages = new Set<string | undefined>(messages?.map(({ id }) => id));
    const next = keepPlaces(listed.current, mounted, ({ row, image }) =>
      Boolean(row && !row.isConnected) && !mountedMessages.has(image.messageId) && (loadedMessages.has(image.messageId) || image.id === onScreen));
    const unchanged = next.length === listed.current.length && next.every((entry, index) => entry === listed.current[index]);
    return unchanged ? listed.current : listed.current = next;
  }, [opened, onScreen, messages, version]);
  const images = useMemo(() => entries.map(({ image }) => image), [entries]);
  if (opened && (!images.length || opened.conversation !== conversation)) setOpened(null);
  const close = () => setOpened(null);
  return (
    <ImageSetContext.Provider value={set}>
      {children}
      {images.length > 0 && (
        <AttachmentPreviewDialog image={images[0]!} images={images} initialIndex={Math.max(0, entries.findIndex(({ element }) => element === opened?.element))} onShow={setOnScreen} onClose={close} />
      )}
    </ImageSetContext.Provider>
  );
}

export function useViewerImage<T extends HTMLElement>(image: PreviewImage | null): { ref: RefObject<T | null>; open: () => void; onLoaded: (loaded: boolean) => void } {
  const set = useContext(ImageSetContext);
  const ref = useRef<T>(null);
  const id = useId();
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const failed = failedSource !== null && failedSource === image?.src;
  useEffect(() => {
    if (!set || !image || !ref.current) return;
    return set.show(ref.current, { ...image, id }, failed);
  }, [set, image, id, failed]);
  return {
    ref,
    open: () => { if (ref.current) set?.open(ref.current); },
    onLoaded: (loaded) => setFailedSource(loaded || !image ? null : image.src),
  };
}

export function useOpenFirstImage(): (within: (element: HTMLElement) => boolean) => void {
  const set = useContext(ImageSetContext);
  return (within) => set?.openFirst(within);
}
