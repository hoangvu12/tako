# App screens

A Screen is what the app shows at one moment, so it has a fixed size. An app in the middle of someone's day says more
than an empty first day.

## Sizes

| For | Screen | Edges | Letters |
|---|---|---|---|
| Phone | 390 x 844 | 20 at the sides; 54 at the top for the status bar; 34 at the bottom for the home bar | title 28 to 34, body 16 or 17, second line 13 to 15, tab label 11 |
| Android phone | 412 x 892 | 16 at the sides; 40 at the top for the status bar; 24 at the bottom for the line you swipe | title 22 to 28, body 14 or 16, tab label 12 |
| Tablet | 820 x 1180 | 32 | as the phone |
| Desktop or web app | 1440 x 900 | side bar 240 to 264, top bar 64, 32 around the content | page title 24 to 28, body 14, table and label 12 or 13 |

These are what people are used to, not a rule, except that anything to tap is at least 44 high and the bars of the phone
stay free.

## A phone Screen

```js
const ink = "#000000", soft = "#666666", accent = "#0000ff";
const text = (words, fontSize, fontWeight = 400, color = ink) => ({ type: "text", text: words, fontSize, fontWeight, color });
const icon = (name, color = ink, size = 24) => ({ type: "icon", icon: `lucide:${name}`, width: size, height: size, color });
const tab = (name, label, on) => ({ type: "frame", name: label, flexDirection: "column", alignItems: "center", gap: 4, flexGrow: 1, flexBasis: 0,
  children: [icon(name, on ? accent : soft), text(label, 11, 600, on ? accent : soft)] });
return Insert("canvas", { type: "frame", name: "First", left: 0, top: 0, width: 390, height: 844, flexDirection: "column", background: "#ffffff", children: [
  { type: "frame", name: "Status bar", height: 54, flexShrink: 0, padding: "0 28px 10px", justifyContent: "space-between", alignItems: "flex-end",
    children: [text("00:00", 16, 600), { type: "frame", gap: 6, children: [icon("signal", ink, 16), icon("wifi", ink, 16), icon("battery-full", ink, 18)] }] },
  { type: "frame", name: "Content", flexDirection: "column", gap: 24, padding: "12px 20px 0", flexGrow: 1, flexBasis: 0, overflow: "hidden", children: [] },
  { type: "frame", name: "Tab bar", height: 83, flexShrink: 0, padding: "10px 8px 34px", background: "#ffffff", borderTop: "1px solid #dddddd",
    children: [tab("square", "Tab one", true), tab("circle", "Tab two", false), tab("triangle", "Tab three", false)] },
] });
```

The bars keep their height and Content takes the rest. With `overflow: "hidden"` a list longer than the Screen is cut
at the tab bar, which shows that it scrolls. End such a list in the middle of a row, never in a gap.

## Worth knowing

- On an iPhone the home bar is a line of 139 x 5, 8 from the bottom, over everything else.
- A field someone is typing in has the keyboard under it: the lower 336 of 844, home bar included. What they need next
  lies above it.
- What comes back on every Screen, such as bars, rows and buttons, is one function you reuse or a Shared part, so
  it is the same everywhere. The current tab is marked. A Screen reached by going deeper has a way back.
- Order on the Canvas is the order of use, left to right: the Screen someone opens first, then what a tap leads to.
- When the content ends halfway, the rest of the height is empty on purpose or is a mistake. Decide which.
- Charts are drawn: bars are frames with heights from the numbers, a line is a `path`, a ring is a `path` with a
  `stroke`. The numbers beside them are the ones drawn.
- A table runs on to the bottom of its panel, or says how many rows it leaves out. Numbers line up on the right.
