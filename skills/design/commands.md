# Commands and properties

`draw_design` takes `code`, the block, with `name` to start a new Design, `design`, the id of one of yours, to go on
with it, or `copy`, the id of any Design you can read, to start a new one as its copy. The block runs on the copy, where
every node has the id it has in the original. It answers with the Design's id, its revision, what the block returned or
logged, warnings, and the pictures the block asked for.

`read_design` takes nothing to list your Designs, `design` to read one, by id or name, and `node` to read only the part
under that id. With `show: "picture"` you see it, and with `show: "sizes"` you get the place and size of every node in it.
With `bot`, a bot's name or id, it does the same with that bot's Designs. To find an id in a large Design, the sizes are
a much shorter answer than the nodes.

`delete_design` deletes the Design with the id `design`, for good; the person may be asked first.

## A block

- Ordinary JavaScript: variables, functions and loops all work. Commands answer at once, so nothing needs `await`.
  There is no network, file or timer.
- All or nothing. When a block fails, the Design stays as it was, and the error names the line, the node and what is
  allowed.
- Each block starts fresh. Only the Design carries over, so find a node again with `Get`, or return its id.

| Command | Does |
|---|---|
| `Insert(parent, node, index?)` | Adds a node with its children and returns its id. `parent` is an id, `"canvas"` for a Screen, or `"parts"` for a Shared part |
| `Update(id, changes)` | Changes properties, `text` or `name`. `null` removes a property |
| `Move(id, parent, index?)` | Moves a node, with everything in it |
| `Delete(id)` | Removes a node, with everything in it |
| `Get(id?, depth?)` | Returns a node with its `children` nested in it; past `depth` levels they are only ids. Without an id, a list of the Screens; `"parts"` lists the Shared parts and `"variables"` the named values |
| `SetVariables(values)` | Sets named values, such as `{ "--accent": "#0000ff" }`, that properties use as `var(--accent)` |
| `TakeScreenshot(id?)` | Adds a picture of a node to the answer, or of the whole Design without an id |

`index` is the place among the parent's children, from 0. Without it the node goes last. Shared parts and named values
keep what repeats in one place: read `shared-parts.md`.

A node keeps its id through `Update` and `Move`, and what the person points at is remembered by that id. `Insert` always
gives new ids, so `Insert("canvas", { ...Get(id), name: "Second", left: 490 })` makes a copy of a Screen. There is no undo:
what a block changed is gone, unless you copied it before.

## Pictures and warnings

The pictures come after the whole block has run and show what it left, at most 4 in one answer. A picture of the whole
Design has its Screens side by side, each under its id and name, and not in their places on the Canvas. Something large is
shown smaller than it is, so for small text take a picture of one part.

The warnings are about the Screens the block changed: a text with too little room, a part that goes past the edge of its
frame or its Screen, and Screens that lie over each other. To cut something off on purpose, such as a row of cards that
goes on past the edge, put it in a frame with `overflow: "hidden"`.

## A node

```js
({ type: "frame", name: "Card", flexDirection: "column", gap: 8, background: "#ffffff", children: [
  { type: "text", text: "Title", fontSize: 17, fontWeight: 600, color: "#000000" },
] })
```

- `type` is `"frame"`, a box that holds other nodes, or `"text"`. There are also `"image"`, `"icon"` and `"path"`: read
  `images-and-fonts.md` for them. `"part"` is a place of a Shared part.
- `name` says what the part is. The person sees the names of Screens, and names help you find a part again.
- `text` is what a text node says. `children` are the nodes in a frame, in order, or the parts of a text.
- Every other key is a property from the table below, on the node itself. There is no `style` object.
- A frame passes nothing on: each text node has its own colour, font and size.
- The server gives each node its `id`.
- Frames go at most 50 levels deep, and one text has at most 10,000 characters.

A frame lays out its children like a CSS flex container: in a row, or in a column with `flexDirection: "column"`. With
`display: "grid"` it is a CSS grid. A frame in `"canvas"` is a Screen. `left` and `top` say where it is on the Canvas.
Without a `height` it is as tall as its content, so give an empty one a `height`, and set that to `null` once a long page
has its content.

## Properties

These are all of them, except those for images, icons and paths alone, with their CSS names, values and meanings. Any other
property or value is an error, and so is one on a node it isn't for: a text with a background is a text in a frame that has it.

What a property accepts:

- **size**: a number of pixels, a percentage such as "50%", or "auto"
- **limit**: a number of pixels, or a percentage such as "50%"
- **offset**: a number of pixels or a percentage, also below 0, or "auto"
- **length**: a number of pixels above 0
- **lengths**: one to four numbers of pixels or percentages, such as "12px 24px"
- **margins**: one to four numbers of pixels or percentages, also below 0, or "auto", such as "0 auto"
- **gaps**: a number of pixels, or two for rows and columns, such as "8px 16px"
- **corners**: one to four numbers of pixels or percentages, from the top left corner on, such as "16px 16px 0 0"
- **number**: a number, 0 or more
- **share**: a number from 0 to 1
- **whole**: a whole number
- **count**: a whole number, 1 or more
- **weight**: a number from 1 to 1000
- **ratio**: a number, or a ratio such as "16 / 9"
- **tracks**: sizes in pixels, "%", "fr", "auto", "min-content", "max-content", "minmax()" and "repeat()", such as "240px 1fr" or "repeat(3, 1fr)"
- **autoTracks**: sizes in pixels, "%", "fr", "auto", "min-content", "max-content" and "minmax()", such as "80px" or "minmax(80px, auto)"
- **span**: a line number, "span 2", or a start and an end such as "1 / 3" or "1 / -1"
- **color**: a CSS colour, such as "#1f2937"
- **background**: a CSS colour, or "linear-gradient()", "radial-gradient()" and "conic-gradient()", such as "linear-gradient(135deg, #f97316, #db2777)"
- **border**: a width, "solid", "dashed" or "dotted", and a colour, such as "1px solid #e5e7eb"
- **shadows**: shadows such as "0 8px 24px #0000001f", with a comma between two; "inset" puts one inside
- **textShadows**: shadows such as "0 1px 2px #00000066", with a comma between two
- **blur**: "blur()" with a number of pixels, such as "blur(12px)"
- **transform**: "rotate()", "translate()", "scale()" and "skew()", such as "rotate(-4deg)"
- **lineHeight**: a number of times the font size below 10, such as 1.4, or pixels such as "24px"
- **spacing**: a number of pixels, or a share of the font size such as "-0.02em"
- **font**: the name of a web font, such as "Playfair Display"
- otherwise, one of the words listed

Pixels are written as `12` or `"12px"`, and `rem` is 16 of them. There is no `calc()`, `vw` or `vh`: work a
number out in the block. Colours are hex, a CSS name, `rgb()`, `hsl()`, `oklch()`, `oklab()`, `lch()`, `lab()` or
`color(srgb ...)`, and are kept as hex.

| Property | Accepts | On | What it is |
|---|---|---|---|
| `position` | `relative`, `absolute` | all | `absolute` takes a node out of the row or grid and places it in the frame it is directly in; `relative` moves it from its place |
| `left` | offset | all | On a Screen its place on the Canvas, in pixels. Elsewhere it needs a `position`, as do the three below |
| `top` | offset | all | |
| `right` | offset | all but Screens | |
| `bottom` | offset | all but Screens | |
| `zIndex` | whole | all but Screens | Which of the nodes in one frame lies on top. Without it, the later one |
| `width` | size | all | Includes padding and border, as every size here |
| `height` | size | all | Without one, as tall as the content |
| `minWidth` | limit | all | |
| `minHeight` | limit | all | |
| `maxWidth` | limit | all | |
| `maxHeight` | limit | all | |
| `aspectRatio` | ratio | frames, images | Width over height. An image has its own without one |
| `margin` | margins | all but Screens | `"auto"` takes the free space |
| `flexGrow` | number | all but Screens | The share of the free space it takes |
| `flexShrink` | number | all but Screens | 1 without one. 0 keeps its size when there is too little room |
| `flexBasis` | size | all but Screens | Its size before it grows or shrinks |
| `alignSelf` | `stretch`, `flex-start`, `center`, `flex-end` | all but Screens | Its own `alignItems` |
| `justifySelf` | `stretch`, `flex-start`, `center`, `flex-end` | all but Screens | In a grid: its own `justifyItems` |
| `gridColumn` | span | all but Screens | In a grid |
| `gridRow` | span | all but Screens | In a grid |
| `display` | `flex`, `grid` | frames | `flex` without one. The five for grid columns, rows and flow, and `justifyItems`, need `grid` |
| `flexDirection` | `row`, `column` | frames | `row` without one. A grid has no use for it, nor for `flexWrap` |
| `flexWrap` | `nowrap`, `wrap` | frames | |
| `justifyContent` | `flex-start`, `center`, `flex-end`, `space-between`, `space-around`, `space-evenly` | frames | Its children along the direction |
| `alignItems` | `stretch`, `flex-start`, `center`, `flex-end` | frames | Its children across the direction, or up and down in a grid |
| `alignContent` | `stretch`, `flex-start`, `center`, `flex-end`, `space-between`, `space-around`, `space-evenly` | frames | The lines, when they wrap |
| `justifyItems` | `stretch`, `flex-start`, `center`, `flex-end` | frames | |
| `gridTemplateColumns` | tracks | frames | |
| `gridTemplateRows` | tracks | frames | |
| `gridAutoColumns` | autoTracks | frames | The columns past the template |
| `gridAutoRows` | autoTracks | frames | The rows past the template |
| `gridAutoFlow` | `row`, `column`, `row dense`, `column dense` | frames | |
| `gap` | gaps | frames | Space between its children |
| `padding` | lengths | frames | Space inside its edges |
| `overflow` | `visible`, `hidden` | frames | `hidden` cuts off what sticks out, also at round corners. A Screen always does |
| `background` | background | frames | The first one lies on top, a colour comes last |
| `border` | border | frames, images | All four sides. `null` on one side leaves that one out |
| `borderTop` | border | frames, images | |
| `borderRight` | border | frames, images | |
| `borderBottom` | border | frames, images | |
| `borderLeft` | border | frames, images | |
| `borderRadius` | corners | frames, images | `"50%"` makes a circle of a square |
| `boxShadow` | shadows | frames but Screens, images | |
| `backdropFilter` | blur | frames but Screens | Blurs what lies under it, for glass |
| `opacity` | share | all | |
| `filter` | blur | all but Screens | Blurs the node with everything in it |
| `transform` | transform | all but Screens | Around its middle, after the layout: nothing else moves |
| `color` | color | texts, inner texts, icons | |
| `fontFamily` | font | texts, inner texts | `Inter` without one. `images-and-fonts.md` says which there are |
| `fontSize` | length | texts, inner texts | 16 without one |
| `fontWeight` | weight | texts, inner texts | 400 is regular, 700 is bold |
| `fontStyle` | `normal`, `italic` | texts, inner texts | |
| `letterSpacing` | spacing | texts, inner texts | |
| `textTransform` | `none`, `uppercase`, `lowercase`, `capitalize` | texts, inner texts | |
| `textDecoration` | `none`, `underline`, `line-through` | texts, inner texts | |
| `textShadow` | textShadows | texts | |
| `lineHeight` | lineHeight | texts | |
| `textAlign` | `left`, `center`, `right` | texts | |
| `whiteSpace` | `pre-wrap`, `nowrap` | texts | `nowrap` keeps it on one line. A line break in the text always counts otherwise |
| `lineClamp` | count | texts | The most lines it shows. "…" ends the last one when words are left out |

A Screen is a frame too, but one that lies on the Canvas: it has no margin, shadow or place in a row, and its sizes and
padding are pixels, not percentages.

These CSS names work as well, and `Get` returns them under the names above: `flex`, `inset`, `placeItems`, `rowGap`,
`columnGap`, `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`, `marginTop`, `marginRight`, `marginBottom`,
`marginLeft`, `borderTopLeftRadius`, `borderTopRightRadius`, `borderBottomRightRadius`, `borderBottomLeftRadius` and
`backgroundColor`.

A Design is a still picture. It has no animations, transitions, media queries or pseudo-classes such as `:hover`: draw
each state and each screen size as its own Screen or frame.

### Words that look different in one text

A text can have `children` instead of `text`, each a text too, for a word in another colour, weight or size:

```js
({ type: "text", fontSize: 18, color: "#000000", children: [
  { type: "text", text: "Some words, " },
  { type: "text", text: "words that stand out", fontWeight: 700, color: "#0000ff" },
  { type: "text", text: " and more words" },
] })
```

They run on in the same lines, so the spaces between them are part of their `text`. An inner text takes the colour, font
and other letter properties of the text around it unless it has its own.

## Examples

Three blocks for one Design, in this order. Here and in the other guides, the words, colours and sizes in the code are
stand-ins that show how to write it. Yours come from the job.

Place the Screens:

```js
return ["First", "Second", "Third"].map((name, i) => Insert("canvas", {
  type: "frame", name, left: i * 490, top: 0, width: 390, height: 844,
  flexDirection: "column", gap: 12, padding: "64px 24px 32px", background: "#ffffff",
}));
```

Fill one, with a function for the part that repeats:

```js
const { id } = Get().find((screen) => screen.name === "First");
const text = (words, fontSize, fontWeight, color = "#000000") => ({ type: "text", text: words, fontSize, fontWeight, color });
const row = (name, value) => ({
  type: "frame", name, justifyContent: "space-between", alignItems: "center",
  padding: "14px 16px", background: "#eeeeee", borderRadius: 8,
  children: [text(name, 17, 600), text(value, 14, 400, "#666666")],
});
Insert(id, text("Title", 34, 700));
for (const [name, value] of [["Row one", "1"], ["Row two", "2"], ["Row three", "3"]]) Insert(id, row(name, value));
```

Change what is there:

```js
const first = Get().find((screen) => screen.name === "First");
const [title, one, two, three] = first.children;
Update(title.id, { text: "New title", fontSize: 30 });
Update(one.id, { background: "#dddddd", borderRadius: null });
Move(three.id, first.id, 1);
Delete(two.id);
```
