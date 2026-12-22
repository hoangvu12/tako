# Slides

Each slide is a Screen, 1920 x 1080, in a row in the order they are shown. People read a slide from the back of a
room while someone talks.

## Usual sizes

| Part | Size |
|---|---|
| Free edge | 120 at the sides, 96 at the top and bottom |
| Title of a slide | 64 to 88, weight 600 or 700, line height 1.1, at most two lines |
| The opening slide's title, a single number or a single sentence | 120 to 240 |
| Other text | 36 to 44, line height 1.3. Nothing below 28 |
| Small line (source, page number, name of the talk) | 24 to 28, at the same place on every slide |

## A slide

```js
const ink = "#000000", soft = "#666666", paper = "#ffffff", accent = "#0000ff";
const text = (words, fontSize, fontWeight = 400, color = ink, more = {}) => ({ type: "text", text: words, fontSize, fontWeight, color, ...more });
const slide = (name, at, children, background = paper) => Insert("canvas", { type: "frame", name, left: at * 2020, top: 0, width: 1920, height: 1080,
  flexDirection: "column", justifyContent: "space-between", padding: "96px 120px", background, children });
return slide("2 Second", 1, [
  text("The title of this slide", 80, 700, ink, { lineHeight: 1.1, maxWidth: 1200 }),
  { type: "frame", name: "Number", alignItems: "flex-end", gap: 32, children: [
    text("123", 240, 700, accent, { lineHeight: 0.9, letterSpacing: "-0.03em" }),
    text("what the number\ncounts", 40, 400, soft, { lineHeight: 1.3 }) ] },
  text("Name of the talk  ·  2", 24, 500, soft),
]);
```

## Worth knowing

- A size in points is meant as in PowerPoint, where a slide is 960 points wide: double it here.
- What the speaker will say stays off the slide.
- Read only the titles, in order: is a step missing, or do two say the same?
- What repeats, such as the page number, stays at the same place.
- Numbers have a source when the person gave them. Numbers you make up are named in your last message.
