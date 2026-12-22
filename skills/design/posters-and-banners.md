# Posters, paper, banners and small marks

One Screen is one side of the finished piece. Most are seen for two seconds, from far or while scrolling; paper in the
hand is read.

## Sizes

When they didn't say where it goes, take the most likely place and name it in your last message. A second place is a
second Screen with the same parts laid out again, not the first one scaled.

| For | Screen |
|---|---|
| Printed poster for a wall, upright | 1080 x 1528 |
| Paper in the hand, upright: A5, A4, US Letter | 559 x 794, 794 x 1123, 816 x 1056 |
| Post in a feed | 1080 x 1350, or 1080 x 1080 |
| Story, phone screen | 1080 x 1920, with nothing important in the top 250 and bottom 300 |
| Cover on a profile or page | 1640 x 624, with everything important in the middle 1000 |
| Link preview | 1200 x 630 |
| Wide banner on a website | 1920 x 600 |
| Printed banner, hung wide | 2400 x 800 |
| Standing banner | 800 x 2000 |
| Avatar | 1024 x 1024, shown as a circle and often 40 wide, so nothing in the corners |
| App icon | 1024 x 1024 with square corners: the phone rounds them |

On a wall, a banner or a post, text below 28 can't be read. Before you draw, add up the heights (lines times size times
line height, plus the gaps and edges): they have to come to less than the sheet.

## Paper

- Paper in the hand is drawn at its real size, 96 to the inch, turned for landscape. 12 points are 16 here, running text
  is 13 to 16, and small print goes down to 12. Another size they name in millimetres: times 3.78.
- The edge can get cut off: what matters stays 64 from the edge of a poster and 24 from that of paper in the hand. A
  print shop may ask for 3 mm more on every side. The Screen is then 22 wider and higher, the background runs to its
  edge, and nothing that matters lies in that strip.
- Lines thinner than 1 and light grey letters vanish in print.
- A sheet with two sides is two Screens. A leaflet folded in three is two landscape Screens of three panels: outside,
  from the left, the flap that folds in, the back, and the front cover.

## A poster

```js
const ink = "#000000", paper = "#ffffff", accent = "#0000ff";
const text = (words, fontSize, fontWeight = 400, color = ink, more = {}) => ({ type: "text", text: words, fontSize, fontWeight, color, ...more });
return Insert("canvas", { type: "frame", name: "Poster", left: 0, top: 0, width: 1080, height: 1528, flexDirection: "column",
  justifyContent: "space-between", padding: 80, background: accent, children: [
  text("Day, date and time", 40, 700, paper, { letterSpacing: "0.08em" }),
  text("THE\nMAIN\nLINE", 260, 900, paper, { lineHeight: 0.86, letterSpacing: "-0.03em" }),
  { type: "frame", name: "Facts", justifyContent: "space-between", alignItems: "flex-end", children: [
    text("Name of the place\nStreet and number", 44, 600, paper, { lineHeight: 1.2 }),
    text("Price", 44, 600, paper) ] },
] });
```

## Worth knowing

- The facts are all there, once: what, day and date, time, place, price or "free", and where to find out more. A day
  given in words, such as this Saturday, becomes its date, worked out from today's. Check the weekday against the date.
- A QR code is an image from a program that makes them, with an empty edge around it. One you draw doesn't scan.
- A logo, avatar or icon is also seen small: put the same shapes on a Screen 32 wide and look at it. A Screen without a
  `background` is see-through when it is exported as PNG.
- For text in a language with accents, such as Vietnamese, choose a font that has its letters, and look at them in a
  close picture. Tight lines need more room there.
- A photo under letters needs a place where they can be read: a calm part of it, or a layer between.
- `transform` turns and scales a part, a `path` draws any shape, and a frame with `overflow: "hidden"` cuts what runs
  off it.
