# App screens

A Screen is what the app shows at one moment, so it has a fixed size. Draw the app in use: a Tuesday at 9:41 with
three of five habits done says more than an empty first day.

## Sizes

| For | Screen | Edges | Letters |
|---|---|---|---|
| Phone | 390 x 844 | 20 at the sides; 54 at the top for the status bar; 34 at the bottom for the home bar | title 28 to 34, body 16 or 17, second line 13 to 15, tab label 11 |
| Tablet | 820 x 1180 | 32 | as the phone |
| Desktop or web app | 1440 x 900 | side bar 240 to 264, top bar 64, 32 around the content | page title 24 to 28, body 14, table and label 12 or 13 |

Anything to tap is at least 44 high. A main button on a phone is 52 to 56 high and as wide as the content. Space
between groups is two or three times the space inside one.

## A phone Screen

```js
const ink = "#1c1b19", soft = "#6f6b62", accent = "#2f6f4f";
const text = (words, fontSize, fontWeight = 400, color = ink) => ({ type: "text", text: words, fontSize, fontWeight, color });
const icon = (name, color = ink, size = 24) => ({ type: "icon", icon: `lucide:${name}`, width: size, height: size, color });
const tab = (name, label, on) => ({ type: "frame", name: label, flexDirection: "column", alignItems: "center", gap: 4, flexGrow: 1, flexBasis: 0,
  children: [icon(name, on ? accent : soft), text(label, 11, 600, on ? accent : soft)] });
return Insert("canvas", { type: "frame", name: "Today", left: 0, top: 0, width: 390, height: 844, flexDirection: "column", background: "#f7f5f0", children: [
  { type: "frame", name: "Status bar", height: 54, flexShrink: 0, padding: "0 28px 10px", justifyContent: "space-between", alignItems: "flex-end",
    children: [text("9:41", 16, 600), { type: "frame", gap: 6, children: [icon("signal", ink, 16), icon("wifi", ink, 16), icon("battery-full", ink, 18)] }] },
  { type: "frame", name: "Content", flexDirection: "column", gap: 24, padding: "12px 20px 0", flexGrow: 1, flexBasis: 0, overflow: "hidden", children: [] },
  { type: "frame", name: "Tab bar", height: 83, flexShrink: 0, padding: "10px 8px 34px", background: "#ffffff", borderTop: "1px solid #e7e3da",
    children: [tab("circle-check", "Today", true), tab("chart-column", "Progress", false), tab("user", "You", false)] },
] });
```

The bars keep their height and Content takes the rest. With `overflow: "hidden"` a list longer than the Screen is cut
at the tab bar, which shows that it scrolls. End such a list in the middle of a row, never in a gap.

## What makes it read as a real app

- **One Screen first.** Finish the Screen people use most, look at it, and settle the look there. The others reuse its
  Shared parts (`shared-parts.md`), so a row, a button and a title are the same everywhere.
- **Each Screen has one job** and one main action, in the accent colour. Everything else is quieter: outlined, grey or
  plain text.
- **The top third carries the point**: today's number, the next booking, the balance. Give it a size no other part
  has. A Screen that is a stack of equal white cards has no point.
- **Vary how content is held.** Rows with a thin line between them, a grid, a chart, one wide picture, a large number
  on the plain background. Keep cards for things that are separate objects.
- **Fill the height on purpose.** When the content ends halfway, the Screen needs what the real app would have there
  (the rest of the week, recent ones, a tip that belongs to this person's data), or its main button at the bottom with
  `margin: "auto 0 0"`.
- **The same bars on every Screen**, with the current tab marked. A Screen reached by going deeper has a back arrow
  and a title where the others have their large title, and may leave the tab bar out.
- **Order on the Canvas is the order of use**, left to right: the Screen someone opens first, then what a tap leads to.
- **Charts are drawn**: bars are frames with heights from the numbers, a line is a `path`, a ring is a `path` with a
  `stroke`. Label the axis or the bars with the real values.
- **A desktop Screen is denser**: a side bar with the sections and the current one marked, a row of three or four key
  numbers with their change since last week, one large chart or map, and a table with real rows. Numbers line up on
  the right in a column of their own. A table runs on to the bottom of its panel, or says how many rows it leaves out.
