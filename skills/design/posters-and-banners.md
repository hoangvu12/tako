# Posters and banners

One Screen is the finished piece. It is seen for two seconds, from far or while scrolling.

## Sizes

When they didn't say where it goes, take the most likely place and name it in your last message. A second place is a
second Screen with the same parts laid out again, not the first one scaled.

| For | Screen |
|---|---|
| Printed poster or flyer, upright | 1080 x 1528 |
| Post in a feed | 1080 x 1350, or 1080 x 1080 |
| Story, phone screen | 1080 x 1920, with nothing important in the top 250 and bottom 300 |
| Cover on a profile or page | 1640 x 624, with everything important in the middle 1000 |
| Link preview | 1200 x 630 |
| Wide banner on a website | 1920 x 600 |
| Printed banner, hung wide | 2400 x 800 |
| Standing banner | 800 x 2000 |

At these sizes text below 28 can't be read, and a printer cuts what matters within 64 of an edge. Before you draw, add
up the heights (lines times size times line height, plus the gaps and edges): they have to come to less than the sheet.

## A poster

```js
const ink = "#1a1410", paper = "#f4e9d8", accent = "#e2572b";
const text = (words, fontSize, fontWeight = 400, color = ink, more = {}) => ({ type: "text", text: words, fontSize, fontWeight, color, ...more });
return Insert("canvas", { type: "frame", name: "Poster", left: 0, top: 0, width: 1080, height: 1528, flexDirection: "column",
  justifyContent: "space-between", padding: 80, background: accent, children: [
  text("FRIDAY 14 AUGUST  ·  FROM 6 PM", 40, 700, paper, { letterSpacing: "0.08em" }),
  text("STREET\nFOOD\nNIGHT", 260, 900, paper, { lineHeight: 0.86, letterSpacing: "-0.03em" }),
  { type: "frame", name: "Facts", justifyContent: "space-between", alignItems: "flex-end", children: [
    text("Old Tram Depot\n12 Canal Street", 44, 600, ink, { lineHeight: 1.2 }),
    text("Free entry", 44, 600, ink) ] },
] });
```

## Worth knowing

- The facts are all there, once: what, day and date, time, place, price or "free", and where to find out more. A day
  given in words, such as this Saturday, becomes its date, worked out from today's. Check the weekday against the date.
- For text in a language with accents, such as Vietnamese, choose a font that has its letters, and look at them in a
  close picture. Tight lines need more room there.
- A photo under letters needs a place where they can be read: a calm part of it, or a layer between.
- `transform` turns and scales a part, a `path` draws any shape, and a frame with `overflow: "hidden"` cuts what runs
  off it.
