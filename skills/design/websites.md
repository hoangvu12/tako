# Websites

A web page is one Screen, 1440 wide, that grows with its content. Other pages of the site are Screens beside it. When
most visitors come by phone (a shop, a restaurant, a booking), also draw the main page 390 wide, as its own Screen.

## Usual sizes at 1440

| Part | Size |
|---|---|
| Content column | 1120 to 1200 wide, in the middle |
| Top bar | 72 to 88 high |
| Space above and below a section | 96 to 128 |
| Headline of the page | 56 to 80, line height 1.05 to 1.15 |
| Headline of a section | 36 to 48 |
| Running text | 18 to 20, line height 1.5, at most 640 wide |
| Small text | 14 to 16 |
| Button | 48 to 56 high, 24 to 32 of padding at the sides |

At 390: 20 at the sides, 56 to 64 between sections, page headline 36 to 44, running text 16 or 17, everything in one
column, buttons as wide as the column.

## A page

```js
const ink = "#000000", soft = "#666666", paper = "#ffffff";
const text = (words, fontSize, fontWeight = 400, color = ink, more = {}) => ({ type: "text", text: words, fontSize, fontWeight, color, ...more });
const section = (name, background, children) => ({ type: "frame", name, flexDirection: "column", alignItems: "center", padding: "112px 0", background,
  children: [{ type: "frame", name: `${name} column`, flexDirection: "column", gap: 48, width: 1160, children }] });
const page = Insert("canvas", { type: "frame", name: "Home", left: 0, top: 0, width: 1440, flexDirection: "column", background: paper });
Insert(page, section("Opening", paper, [
  text("The headline,\non two lines", 72, 700, ink, { lineHeight: 1.05, letterSpacing: "-0.02em" }),
  text("A sentence below it that may run on to a second line when it is long.", 20, 400, soft, { lineHeight: 1.5, maxWidth: 560 }),
]));
return page;
```

Place the Screen with a `height` when it is still empty, and set that to `null` in the block that adds its first
section. Draw one section per block. A picture of a whole page is small, so take the picture of the section.

## Worth knowing

- An image keeps its own size in a row and pushes the rest out, so give it a `width` and a `height` in pixels that you
  worked out from the row. See `images-and-fonts.md` for photos.
- For booking or buying, draw the page and then the steps after the button, as Screens with real choices filled in.
- An e-mail is one column, 600 wide. Most mail programs show Arial, Georgia and the like instead of a web font, so draw
  it with `Arimo` or `Gelasio`. Many people see it without its pictures first, so the words can't be in them. A Design
  shows how it looks and doesn't become the e-mail itself.
- Write as this business would: its services, prices, street and hours. A line that fits any business says nothing.
