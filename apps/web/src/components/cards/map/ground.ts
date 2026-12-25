import { Map as MapLibre, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// maplibre-gl 6 cannot find its worker file inside a bundle; Vite hands over its address this way.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { leastZoom, MOST_ZOOM, type Camera } from "./geo";

const STYLES = { dark: "https://tiles.openfreemap.org/styles/dark", light: "https://tiles.openfreemap.org/styles/positron" };
const STYLE_WITHIN_MS = 8_000;
const FADE_MS = 160;
const GLIDE_MS = { first: 250, perLevel: 70, most: 600 };

const LAND = "#2a2a2a";

const DARK_NAMES = { text: "#8a8a8a", halo: "#2a2a2acc" };
const DARK_COLOURS: Record<string, string> = {
  background: LAND, landuse_residential: LAND, landcover_wood: "#26332c", landuse_park: "#26332c", water: "#19222e", waterway: "#19222e",
  building: "#313131", road_area_pier: LAND, road_pier: LAND, highway_path: "#363636", highway_minor: "#3b3b3b",
  highway_major_casing: LAND, highway_major_inner: "#474747", highway_major_subtle: "#474747", highway_motorway_casing: LAND, highway_motorway_inner: "#4d4d4d", highway_motorway_subtle: "#4d4d4d",
  "aeroway-area": "#313131", "aeroway-taxiway": "#363636", "aeroway-runway": "#3b3b3b", landcover_ice_shelf: "#333333", landcover_glacier: "#333333",
  boundary_state: "#4d4d4d", "boundary_country_z0-4": "#4d4d4d", "boundary_country_z5-": "#4d4d4d",
  railway_transit: "#3b3b3b", railway_transit_dashline: LAND, railway_minor: "#3b3b3b", railway_minor_dashline: LAND, railway: "#3b3b3b", railway_dashline: LAND,
};

/** OpenFreeMap's dark style draws land near black; land has to stand clearly lighter than the chat behind the card. */
function lighterLand(style: StyleSpecification): StyleSpecification {
  for (const layer of style.layers) {
    const paint = (layer.paint ??= {}) as Record<string, unknown>;
    const colour = DARK_COLOURS[layer.id];
    if (colour) paint[`${layer.type}-color`] = colour;
    if (layer.type === "symbol" && paint["text-color"]) Object.assign(paint, { "text-color": DARK_NAMES.text, "text-halo-color": DARK_NAMES.halo });
  }
  return style;
}

async function styleFor(scheme: keyof typeof STYLES): Promise<StyleSpecification> {
  const answer = await fetch(STYLES[scheme], { signal: AbortSignal.timeout(STYLE_WITHIN_MS), referrerPolicy: "no-referrer" });
  if (!answer.ok) throw new Error(`map style: ${answer.status}`);
  const style = await answer.json() as StyleSpecification;
  return scheme === "dark" ? lighterLand(style) : style;
}

export interface Ground {
  glideTo(camera: Camera): void;
  resize(): void;
  remove(): void;
}

setWorkerUrl(workerUrl);

export interface GroundOptions {
  scheme: keyof typeof STYLES;
  camera: Camera;
  /** Shown by MapLibre when someone scrolls or drags with one finger over the map. */
  hints: { wheel: string; wheelOnMac: string; touch: string };
  onMove(camera: Camera): void;
  /** Called once, after the ground has removed itself, when the map cannot be drawn here or its first tiles cannot be had. */
  onFail(error: unknown): void;
}

/** Draws the streets under a map card. Rejects when the style cannot be fetched. */
export async function mountGround(host: HTMLElement, { scheme, camera, hints, onMove, onFail }: GroundOptions): Promise<Ground> {
  const style = await styleFor(scheme);
  const canvas = host.appendChild(document.createElement("div"));
  Object.assign(canvas.style, { position: "absolute", inset: "0", opacity: "0", transition: `opacity ${FADE_MS}ms ease-out` });
  const map = new MapLibre({
    container: canvas, style, center: [camera.centre.lon, camera.centre.lat], zoom: camera.zoom,
    minZoom: leastZoom(host.clientWidth), maxZoom: MOST_ZOOM,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: true,
    locale: { "CooperativeGesturesHandler.WindowsHelpText": hints.wheel, "CooperativeGesturesHandler.MacHelpText": hints.wheelOnMac, "CooperativeGesturesHandler.MobileHelpText": hints.touch },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.on("move", () => { const { lng, lat } = map.getCenter(); onMove({ centre: { lat, lon: lng }, zoom: map.getZoom() }); });
  const remove = () => { map.remove(); canvas.remove(); };
  // maplibre-gl 6 reports a missing WebGL2 context, a worker that will not start and a failed tile all through "error".
  const failed = map.on("error", ({ error }) => { failed.unsubscribe(); remove(); onFail(error); });
  map.once("load", () => { failed.unsubscribe(); canvas.style.opacity = "1"; });
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  return {
    glideTo({ centre, zoom }) {
      const levels = Math.abs(zoom - map.getZoom());
      map.easeTo({ center: [centre.lon, centre.lat], zoom, duration: still.matches ? 0 : Math.min(GLIDE_MS.most, GLIDE_MS.first + GLIDE_MS.perLevel * Math.max(0, levels - 1)) });
    },
    resize: () => map.resize(),
    remove,
  };
}
