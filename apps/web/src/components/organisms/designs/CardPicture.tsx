import { useEffect, useState } from "react";
import { ImageOff } from "@/icons";
import { cn } from "@/lib/cn";
import type { DesignPictureFile } from "../../../../../../packages/shared/design/design";
import { designPicturePath } from "../../../../../../packages/shared/design/routes";
import { useMotionReduced } from "@/components/molecules/SheetMotion";

const SWAP_MS = 400;

interface Layer {
  picture: DesignPictureFile;
  state: "loading" | "shown" | "missing";
  isFirst: boolean;
}

interface CardPictureProps {
  botId: string;
  picture: DesignPictureFile | undefined;
  onShown?: (file: string) => void;
  loading?: "lazy";
  className: string;
}

export function CardPicture({ botId, picture, onShown, loading, className }: CardPictureProps) {
  const reduced = useMotionReduced();
  const [layers, setLayers] = useState<Layer[]>(() => (picture ? [{ picture, state: "loading", isFirst: true }] : []));
  if (picture && layers.at(-1)?.picture.file !== picture.file) setLayers([...layers, { picture, state: "loading", isFirst: false }]);
  const top = layers.findLast(({ state }) => state === "shown");
  const file = top?.picture.file;

  useEffect(() => {
    if (!file) return;
    const swapped = setTimeout(() => setLayers((now) => now.slice(now.findIndex((layer) => layer.picture.file === file))), reduced ? 0 : SWAP_MS);
    return () => clearTimeout(swapped);
  }, [file, reduced]);

  const mark = (named: string, state: Layer["state"]) => setLayers((now) => now.map((layer) => (layer.picture.file === named ? { ...layer, state } : layer)));
  if (layers.length && layers.every(({ state }) => state === "missing")) return <span data-picture-missing="" className="absolute inset-0 grid place-items-center text-ink-tertiary"><ImageOff size={20} aria-hidden="true" /></span>;
  return layers.map((layer) => {
    const { picture: { file: own, w, h }, state, isFirst } = layer;
    if (state === "missing") return null;
    const isSeen = layer === top || (isFirst && !top), isOld = state === "shown" && layer !== top;
    return (
      <img
        key={own}
        src={designPicturePath(botId, own)}
        width={w}
        height={h}
        alt=""
        loading={loading}
        draggable={false}
        onLoad={() => { mark(own, "shown"); onShown?.(own); }}
        onError={() => mark(own, "missing")}
        className={cn("absolute inset-0 size-full object-contain", className, !reduced && "transition-opacity duration-base", isOld && "delay-200", !isSeen && "opacity-0")}
      />
    );
  });
}
