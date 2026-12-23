import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode, type RefObject } from "react";
import type { PreviewImage } from "./AttachmentPreview";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";

export interface ViewerImage extends PreviewImage {
  id?: string;
  messageId?: string;
  /** Still waiting in the message box, under this id. */
  attachmentId?: string;
}

interface Tile {
  image: PreviewImage;
  failed: boolean;
}

interface Viewing {
  conversation?: string;
  images: ViewerImage[];
  onScreen: string;
}

interface ImageSet {
  show: (element: HTMLElement, image: PreviewImage, failed: boolean) => () => void;
  open: (element: HTMLElement) => void;
  openFirst: (within: (element: HTMLElement) => boolean) => void;
}

const ImageSetContext = createContext<ImageSet | null>(null);

const before = (a: HTMLElement, b: HTMLElement) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
const messageOf = (element: HTMLElement) => element.closest<HTMLElement>("[data-mid]")?.dataset.mid;

export function MessageImageViewer({ children }: { children: ReactNode }) {
  const outer = useContext(ImageSetContext);
  return outer ? children : <ConversationImageViewer>{children}</ConversationImageViewer>;
}

export function WithheldImages({ children }: { children: ReactNode }) {
  return <ImageSetContext.Provider value={null}>{children}</ImageSetContext.Provider>;
}

export function ConversationImageViewer({ conversation, messages, transcript, children }: {
  conversation?: string;
  messages?: readonly { id: string }[];
  transcript?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const tiles = useRef(new Map<HTMLElement, Tile>());
  const lost = useRef(new WeakSet<ViewerImage>());
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [, tilesChanged] = useReducer((count: number) => count + 1, 0);
  const set = useMemo<ImageSet>(() => {
    const showable = () => [...tiles.current.keys()].filter((element) => !tiles.current.get(element)!.failed).sort(before);
    const open = (element: HTMLElement) => {
      const elements = showable();
      const at = elements.indexOf(element);
      if (at < 0) return;
      const images = elements.map((tile, index) => ({ ...tiles.current.get(tile)!.image, id: String(index), messageId: messageOf(tile) }));
      setViewing({ conversation, images, onScreen: images[at]!.id });
    };
    return {
      show(element, image, failed) {
        const tile = { image, failed };
        tiles.current.set(element, tile);
        tilesChanged();
        return () => {
          if (tiles.current.get(element) !== tile) return;
          tiles.current.delete(element);
          tilesChanged();
        };
      },
      open,
      openFirst(within) {
        const first = showable().find(within);
        if (first) open(first);
      },
    };
  }, [conversation]);
  useEffect(() => {
    if (!viewing) return;
    const mayShow = ({ src, messageId }: ViewerImage) => {
      const drawn = [...tiles.current].filter(([element, tile]) => tile.image.src === src && messageOf(element) === messageId);
      if (drawn.length) return drawn.some(([, tile]) => !tile.failed);
      return messageId !== undefined && Boolean(messages?.some(({ id }) => id === messageId)) && !transcript?.current?.querySelector(`[data-mid="${CSS.escape(messageId)}"]`);
    };
    for (const image of viewing.images) if (!mayShow(image)) lost.current.add(image);
    const images = viewing.images.filter((image) => image.id === viewing.onScreen || !lost.current.has(image));
    if (images.length < viewing.images.length) setViewing({ ...viewing, images });
  });
  if (viewing && viewing.conversation !== conversation) setViewing(null);
  const onShow = useCallback((onScreen: string) => setViewing((now) => now && { ...now, onScreen }), []);
  return (
    <ImageSetContext.Provider value={set}>
      {children}
      {viewing && (
        <AttachmentPreviewDialog image={viewing.images[0]!} images={viewing.images} initialIndex={viewing.images.findIndex(({ id }) => id === viewing.onScreen)} onShow={onShow} onClose={() => setViewing(null)} />
      )}
    </ImageSetContext.Provider>
  );
}

export function useViewerImage<T extends HTMLElement>(image: PreviewImage | null): { ref: RefObject<T | null>; open: () => void; onLoaded: (loaded: boolean) => void } {
  const set = useContext(ImageSetContext);
  const ref = useRef<T>(null);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const failed = failedSource !== null && failedSource === image?.src;
  useEffect(() => {
    if (!set || !image || !ref.current) return;
    return set.show(ref.current, image, failed);
  }, [set, image, failed]);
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
