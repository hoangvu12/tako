import type { DesignCardPayload } from "../../../packages/shared/design/card.ts";
import type { Design, DesignNode, DesignStyle } from "../../../packages/shared/design/design.ts";

export const DESIGN_ID = "dsg_7a1b5e00";
export const TRIPS_PICTURE = { file: "trips.png", w: 960, h: 609 };

type Drawn = DesignStyle & { name?: string; text?: string; children?: Drawn[] };
interface Look { paper: string; ink: string; quiet: string; tile: string; photo: string }

function nodesOf(id: string, { children, ...own }: Drawn): Record<string, DesignNode> {
  if (own.text !== undefined) return { [id]: { id, type: "text", ...own } };
  const inside = (children ?? []).map((child, index) => ({ id: `${id}-${index}`, child }));
  return Object.assign({ [id]: { id, type: "frame", ...own, children: inside.map((one) => one.id) } }, ...inside.map((one) => nodesOf(one.id, one.child)));
}

const screen = (name: string, left: number, { paper, ink, quiet, tile, photo }: Look, when: string, rows: Array<[string, string]>): Drawn => ({
  name, left, top: 0, width: 390, height: 844, flexDirection: "column", gap: 18, padding: "56px 28px 28px", background: paper,
  children: [
    { text: name, fontSize: 34, fontWeight: 700, color: ink },
    { height: 260, borderRadius: 24, background: photo },
    { text: when, fontSize: 17, color: quiet },
    { flexDirection: "column", gap: 20, children: rows.map(([title, detail]) => ({
      gap: 14, alignItems: "center", children: [
        { width: 46, height: 46, borderRadius: 14, background: tile },
        { flexDirection: "column", gap: 2, children: [{ text: title, fontSize: 17, fontWeight: 600, color: ink }, { text: detail, fontSize: 14, color: quiet }] },
      ],
    })) },
  ],
});

const SCREENS: Record<string, Drawn> = {
  today: screen("Today", 0, { paper: "#fbf7f1", ink: "#22302c", quiet: "#7a7568", tile: "#eadfce", photo: "#e59a5c" }, "Friday to Sunday",
    [["Train to the lake", "8:12, platform 4"], ["Lunch by the pier", "Table for two"], ["Cabin key", "Ask at the harbour"], ["Sunset walk", "Two hours"]]),
  trip: screen("Trip", 470, { paper: "#16302b", ink: "#f3efe6", quiet: "#a9bdb4", tile: "#28483f", photo: "#3f7f6d" }, "Two nights at the lake",
    [["Friday", "Arrive, dinner in town"], ["Saturday", "Boat, then the old fort"], ["Sunday", "Market and home"], ["Bookings", "Three, all paid"]]),
  packing: screen("Packing list", 940, { paper: "#e8eefc", ink: "#1e2a4a", quiet: "#66719a", tile: "#cbd8f8", photo: "#8fa9ef" }, "Six of ten packed",
    [["Rain jacket", "Showers on Saturday"], ["Good shoes", "The fort is steep"], ["Charger", "In the blue bag"], ["Swimwear", "Not packed yet"]]),
};

export function tripsDesign(botId: string): Design {
  const nodes = Object.assign({}, ...Object.entries(SCREENS).map(([id, drawn]) => nodesOf(id, drawn)));
  return { v: 1, id: DESIGN_ID, botId, name: "Weekend trips", revision: 3, createdAt: 0, updatedAt: 0, screens: Object.keys(SCREENS), nodes };
}

export function tripsCard(botId: string, state: DesignCardPayload["state"], changes: Partial<DesignCardPayload> = {}): DesignCardPayload {
  return {
    v: 1, botId, designId: DESIGN_ID, name: "Weekend trips", revision: 3, state,
    screens: Object.entries(SCREENS).map(([id, { name }]) => ({ id, name: name! })), picture: TRIPS_PICTURE, ...changes,
  };
}
