# Commands and properties

`draw_design` takes `code`, the block, with `name` to start a new Design, `design`, the id of one of yours, to go on
with it, or `copy`, the id of any Design you can read, to start a new one as its copy. The block runs on the copy, where
every node has the id it has in the original. It answers with the Design's id, its revision, what the block returned or logged, and warnings.

`read_design` takes nothing to list your Designs, `design` to read one, by id or name, and `node` to read only the part
under that id. With `bot`, a bot's name or id, it does the same with that bot's Designs.

`delete_design` deletes the Design with the id `design`, for good; the person may be asked first.

## A block

- Ordinary JavaScript: variables, functions and loops all work. Commands answer at once, so nothing needs `await`.
  There is no network, file or timer.
- All or nothing. When a block fails, the Design stays as it was, and the error names the line, the node and what is
  allowed.
- Each block starts fresh. Only the Design carries over, so find a node again with `Get`, or return its id.

| Command | Does |
|---|---|
| `Insert(parent, node, index?)` | Adds a node with its children and returns its id. `parent` is an id, or `"canvas"` for a Screen |
| `Update(id, changes)` | Changes properties, `text` or `name`. `null` removes a property |
| `Move(id, parent, index?)` | Moves a node, with everything in it |
| `Delete(id)` | Removes a node, with everything in it |
| `Get(id?, depth?)` | Returns a node with its `children` nested in it; past `depth` levels they are only ids. Without an id, a list of the Screens |

`index` is the place among the parent's children, from 0. Without it the node goes last.

## A node

```js
({ type: "frame", name: "Card", flexDirection: "column", gap: 8, background: "#ffffff", children: [
  { type: "text", text: "Morning walk", fontSize: 17, fontWeight: 600, color: "#1c1b19" },
] })
```

- `type` is `"frame"`, a box that holds other nodes, or `"text"`.
- `name` says what the part is. The person sees the names of Screens, and names help you find a part again.
- `text` is what a text node says. `children` are the nodes in a frame, in order.
- Every other key is a property from the table below, on the node itself. There is no `style` object.
- Nothing is inherited: each text node has its own colour, font and size.
- The server gives each node its `id`.
- Frames go at most 50 levels deep, and one text has at most 10,000 characters.

A frame lays out its children like a CSS flex container: in a row, or in a column with `flexDirection: "column"`. A
frame in `"canvas"` is a Screen. `left` and `top` say where it is on the Canvas. Without a `height` it is as tall as its
content, so give an empty one a `height`, and set that to `null` once a long page has its content.

## Properties

These are all of them, with their CSS names and meanings. Any other property or value is an error, and so is one on a node
it isn't for: a text with a background is a text in a frame that has it.

What a property accepts:

- **size**: a number of pixels, a percentage such as `"50%"`, or `"auto"`
- **length**: a number of pixels
- **lengths**: one length for all sides, or two to four in the CSS order, such as `"12px 24px"`
- **number**: a plain number
- **color**: a CSS colour, such as `"#1f2937"`
- otherwise, one of the words listed

| Property | Accepts | On | What it is |
|---|---|---|---|
| `left` | length | Screens | Its place on the Canvas, from the left |
| `top` | length | Screens | Its place on the Canvas, from the top |
| `width` | size | all | |
| `height` | size | all | |
| `flexGrow` | number | all | The share of the free space it takes |
| `flexDirection` | `row`, `column` | frames | Which way it lays out its children |
| `justifyContent` | `flex-start`, `center`, `flex-end`, `space-between`, `space-around`, `space-evenly` | frames | Its children along that direction |
| `alignItems` | `stretch`, `flex-start`, `center`, `flex-end` | frames | Its children across it |
| `gap` | length | frames | Space between its children |
| `padding` | lengths | frames | Space inside its edges |
| `background` | color | frames | |
| `borderRadius` | length | frames | |
| `color` | color | texts | The colour of the letters |
| `fontFamily` | `Inter`, `Geist`, `Geist Mono` | texts | `Inter` without one |
| `fontSize` | length | texts | |
| `fontWeight` | number | texts | 400 is regular, 700 is bold |
| `lineHeight` | number | texts | Times the font size, such as 1.4 |
| `textAlign` | `left`, `center`, `right` | texts | |

A Screen is a frame too, and takes everything a frame takes.

## Examples

Three blocks for one Design, in this order.

Place the Screens:

```js
return ["Today", "Habit", "Progress"].map((name, i) => Insert("canvas", {
  type: "frame", name, left: i * 490, top: 0, width: 390, height: 844,
  flexDirection: "column", gap: 12, padding: "64px 24px 32px", background: "#f7f5f0",
}));
```

Fill one, with a function for the part that repeats:

```js
const { id } = Get().find((screen) => screen.name === "Today");
const text = (words, fontSize, fontWeight, color = "#1c1b19") => ({ type: "text", text: words, fontSize, fontWeight, color });
const habit = (name, days) => ({
  type: "frame", name, justifyContent: "space-between", alignItems: "center",
  padding: "14px 16px", background: "#ffffff", borderRadius: 16,
  children: [text(name, 17, 600), text(`${days} days`, 14, 400, "#6f6b62")],
});
Insert(id, text("Today", 34, 700));
for (const [name, days] of [["Read 20 pages", 12], ["Morning walk", 5], ["Piano", 31]]) Insert(id, habit(name, days));
```

Change what is there:

```js
const today = Get().find((screen) => screen.name === "Today");
const [title, reading, walk, piano] = today.children;
Update(title.id, { text: "Good morning", fontSize: 30 });
Update(reading.id, { background: "#e4f2e7", borderRadius: null });
Move(piano.id, today.id, 1);
Delete(walk.id);
```
