# Posters and banners

One Screen is the finished piece. It is seen for two seconds, from far or while scrolling, so one thing has to catch
the eye and the facts have to be readable right after.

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

At these sizes the main line is 120 or more high in letters, the facts 40 to 64, and nothing is below 28. Keep 64 to
96 free at every edge, except for a picture or a colour that runs off it. Before you draw, add up the heights (lines
times size times line height, plus the gaps and edges): they have to come to less than the sheet.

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

## What makes it work

- **Three steps of reading.** First the one thing: the name of the event set huge, or one picture. Then when and
  where, a quarter to a third of its size. Then the rest, small: price, who, a link. Each step is clearly smaller
  than the one before, and there are no sizes in between.
- **The one thing takes a third of the area or more.** Set the main line so large that it nearly reaches both edges;
  break it into short lines and tighten `lineHeight` to 0.85 to 1.
- **A font with a character.** The main line is where a heavy condensed, a wide display or a sharp serif font shows
  what kind of evening this is; see `images-and-fonts.md`. The facts stay in a plain font. For text in a language
  with accents, such as Vietnamese, choose a font that has its letters, and look at them in a close picture.
- **Few colours, used boldly.** Two or three, with the whole background in one of them. A photo runs to all four
  edges, with a dark or coloured layer on it where letters lie.
- **Use the whole sheet.** Hang the parts on the edges: a line at the very top, the main thing through the middle,
  the facts along the bottom. Everything in a neat pile in the centre with empty corners reads as a slide.
- **Every fact once**: what, day and date, time, place, price or "free", and where to find out more. A day given in
  words, such as this Saturday, becomes its date, worked out from today's. Check the weekday against the date.
- **A wide banner reads left to right**: the main line takes most of the width at the left, the facts stand in a
  column at the right or run along the bottom. A picture takes one end, edge to edge. Leave out what a poster would
  have in its third step.
- **Shapes are allowed.** A large circle, a band at an angle with `transform`, a drawn `path`, a word that runs off
  the edge on purpose (in a frame with `overflow: "hidden"`). One such move, not five.
