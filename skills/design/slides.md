# Slides

Each slide is a Screen, 1920 x 1080, in a row in the order they are shown. People read a slide from the back of a
room while someone talks, so it holds one thought and few words.

## Sizes

| Part | Size |
|---|---|
| Free edge | 120 at the sides, 96 at the top and bottom |
| Title of a slide | 64 to 88, weight 600 or 700, line height 1.1, at most two lines |
| The opening slide's title, a single number or a single sentence | 120 to 240 |
| Other text | 36 to 44, line height 1.3. Nothing below 28 |
| Small line (source, page number, name of the talk) | 24 to 28, at the same place on every slide |

## A slide

```js
const ink = "#1d1b16", soft = "#6e6a5e", paper = "#f8f4ea", accent = "#d99a00";
const text = (words, fontSize, fontWeight = 400, color = ink, more = {}) => ({ type: "text", text: words, fontSize, fontWeight, color, ...more });
const slide = (name, at, children, background = paper) => Insert("canvas", { type: "frame", name, left: at * 2020, top: 0, width: 1920, height: 1080,
  flexDirection: "column", justifyContent: "space-between", padding: "96px 120px", background, children });
return slide("2 Roofs", 1, [
  text("A flat roof is a meadow nobody uses", 80, 700, ink, { lineHeight: 1.1, maxWidth: 1200 }),
  { type: "frame", name: "Number", alignItems: "flex-end", gap: 32, children: [
    text("1,400", 240, 700, accent, { lineHeight: 0.9, letterSpacing: "-0.03em" }),
    text("hectares of flat roof\nin this city", 40, 400, soft, { lineHeight: 1.3 }) ] },
  text("Bees on city roofs  ·  2", 24, 500, soft),
]);
```

## What makes it a good deck

- **Write the story first**, one sentence per slide: what the listener should think after it. That sentence, cut
  short, is the slide's title. "Honey from one roof pays for the hive in a year" is a title; "Economics" is a label.
- **About 25 words on a slide.** What the speaker will say stays out. A list has at most four lines, each a few
  words.
- **Change the kind of slide** from one to the next: an opening with the name of the talk, one sentence alone, one
  huge number with what it counts, a picture that fills the slide with a few words on it, two things side by side, a
  simple chart with its one point marked in the accent, steps in a row, a closing ask. A deck of title-plus-bullets
  six times is the thing to avoid.
- **Keep what repeats in place.** Titles start at the same corner, the small line stays where it is, the colours and
  the font are the same. Two or three slides may turn the colours round (light letters on ink or on the accent) to
  mark the opening, a turn in the story and the end.
- **Fill the slide.** The content reaches from the top edge to the bottom edge: a title at the top with a large
  number or picture below it, or one sentence set large in the middle of the height. A title with two lines under it
  and an empty lower half needs a bigger thought or a picture.
- **Left, large and few.** Titles and text start at the left edge. Only a single sentence or number alone on its
  slide may stand in the middle.
- **Numbers are real and have a source** in the small line when the person gave them. Numbers you make up for the
  shape of the story are named in your last message.
- **A picture fills** the whole slide or a whole half, to the edges. Small pictures in a corner look pasted on.
