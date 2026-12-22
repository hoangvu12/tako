# Websites

A web page is one Screen, 1440 wide, that grows with its content. Other pages of the site are Screens beside it. When
most visitors come by phone (a shop, a restaurant, a booking), also draw the main page 390 wide, as its own Screen.

## Sizes at 1440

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
const ink = "#1b1a17", soft = "#6b665c", paper = "#f6f1e7", accent = "#b4532a";
const text = (words, fontSize, fontWeight = 400, color = ink, more = {}) => ({ type: "text", text: words, fontSize, fontWeight, color, ...more });
const section = (name, background, children) => ({ type: "frame", name, flexDirection: "column", alignItems: "center", padding: "112px 0", background,
  children: [{ type: "frame", name: `${name} column`, flexDirection: "column", gap: 48, width: 1160, children }] });
const page = Insert("canvas", { type: "frame", name: "Home", left: 0, top: 0, width: 1440, flexDirection: "column", background: paper });
Insert(page, section("Opening", paper, [
  text("A fresh cut,\nbooked in a minute", 72, 700, ink, { lineHeight: 1.05, letterSpacing: "-0.02em" }),
  text("Pick a barber and a time. We keep the chair free for you.", 20, 400, soft, { lineHeight: 1.5, maxWidth: 560 }),
]));
return page;
```

Place the Screen with a `height` when it is still empty, and set that to `null` in the block that adds its first
section. Draw one section per block. A picture of a whole page is small, so take the picture of the section.

## What makes it read as a real site

- **The first view says what this is and what to do**: within the top 800 pixels a headline about this business in
  its own words, one main button, and a picture of the real thing. The top bar has the name, three to five links and
  the same main button.
- **Every section looks different from the one before it.** Change the layout, not only the words: text beside a
  picture, a wide picture with a few words on it, a list of prices with lines between the rows, one large quote, a
  map beside the opening hours, a row of faces. Three equal cards in a row may appear once on a page.
- **Uneven columns.** Split a row 5 to 7 or 4 to 8, let a picture run to the edge of the page, start text at the left
  of the column. Text in the middle is for a short closing call, not for every section.
- **Pictures carry it.** A place, a meal, a product, a person: show a photo of it, large. See
  `images-and-fonts.md`. A page with only text and icons reads as a template. An image keeps its own size in a row
  and pushes the rest out, so give it a `width` and a `height` in pixels that you worked out from the row.
- **Change the background between sections** two or three times down the page: paper, a darker tone, one section in
  the accent or in ink with light letters. The same white from top to bottom reads as one long list.
- **Write as the business would.** Names of real services with prices and times, a street and opening hours, a
  sentence a customer said. Leave out lines that fit any business.
- **End the page**: a last call with the main button, then a footer with address, hours, contact and the small links.
- **A flow gets its steps as Screens.** For booking or buying, draw the page and then the steps after the button,
  each with real choices filled in.
