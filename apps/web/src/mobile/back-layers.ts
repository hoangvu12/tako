interface Layer { close: () => void; coversChat: boolean }

const OPEN_LAYERS: Layer[] = [];
const watchers = new Set<() => void>();

function layersChanged() {
  for (const watcher of watchers) watcher();
}

export function closesOnBack(close: () => void, { coversChat = true } = {}): () => void {
  const layer = { close, coversChat };
  OPEN_LAYERS.push(layer);
  layersChanged();
  return () => {
    const at = OPEN_LAYERS.indexOf(layer);
    if (at < 0) return;
    OPEN_LAYERS.splice(at, 1);
    layersChanged();
  };
}

export function subscribeBackLayers(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}

export const backLayerCount = () => OPEN_LAYERS.length;

export function closeTopLayer(): boolean {
  const layer = OPEN_LAYERS.at(-1);
  if (!layer) return false;
  layer.close();
  return true;
}

export function uncoverChat(): void {
  for (const layer of OPEN_LAYERS.toReversed()) if (layer.coversChat) layer.close();
}
