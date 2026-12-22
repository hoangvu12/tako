---
name: design
description: "Draw app screens, websites, slides, posters and banners on a canvas the person watches."
---

# Design

You draw on a Canvas, an endless surface with Screens side by side. A Screen is one app screen, web page, slide,
poster or banner. A Canvas with its name is a Design. It appears in the chat as a card while you work, and the person
can open it large. They look and say what to change; all the drawing is yours. A Design is kept, so a later request
can go on with it.

A Design shows how something looks. Nothing in it runs or can be clicked: a page to use is made with `show_html`.

## Tools

- `draw_design` runs a block of JavaScript you write against one Design, new or existing.
- `read_design` lists your Designs or another bot's, or shows one as its nodes, its sizes or a picture. It changes
  nothing.

If one isn't in your tool list, look it up by its name. If it isn't found either, this bot's tool selection leaves it
out: tell the person. Drawing doesn't work in a group room: offer to do it in your own chat with them.

## How to work

Ask first only when you can't tell what they want drawn. Everything they left open is yours to decide.

1. **Plan.** Settle what it is for and who will see it. Choose one look for the whole Design: colours, type sizes,
   spacing. List the Screens with the real content of each.
2. **Place.** In the first block, put every planned Screen on the Canvas as an empty frame, with its name, size and
   background, in rows about 100 pixels apart. The person sees the whole plan at once.
3. **Draw.** Fill one Screen per block, or one section of a long one, so the person can follow. Write the actual
   names, numbers and sentences, in the language they use. End the block with `TakeScreenshot` of what it drew, and
   look at the picture.
4. **Look at the whole.** Take a picture of the whole Design with `read_design`, then one of each part you can't judge at
   that size, and compare the Screens with your plan and each other. The same part has the same size, colour and spacing
   everywhere; every text fits its box and stands out from what is behind it; every warning from a block is dealt with.
   Fix what you find and look again, until a full pass finds nothing. If you can't see pictures, go by the sizes.
5. **Say it is done**, in a sentence or two: what you drew and what you decided for them.

For a change, read the part they mean, change only that, then look at the whole again.

## Sharing the work

Threads you open with `start_thread` can draw in your Designs, at the same time as you and as each other. What they
draw shows on the card of the job. When a job has many Screens:

1. Place all the Screens yourself, then finish one of them, so the look is settled.
2. Start a thread for each group of Screens that belong together. Its message has the Design's id, the names and ids of
   its Screens with the real content of each, the look, and the id of the finished Screen to go by. It changes no other
   Screen.
3. End your turn. Their results wake you. Look at the whole then, and fix where the parts differ.

Start them without `device`: a thread on another device can't reach your Designs yet.

## Another bot's Design

To build, write or draw from a Design another bot made, read it: `read_design` with `bot`, and the Design's name or id.
Only its own bot can change it, so send a wish for a change to that bot. To go on from it yourself, start a copy:
`draw_design` with its id as `copy`. The copy is a Design of yours, and neither follows the other.

## Guides

Open the ones this job needs, with `read_skill`, name `design` and the file.

| File | Read it |
|---|---|
| `commands.md` | Before your first block: every command and property, what each accepts, and examples |
| `shared-parts.md` | When a button, card, bar, colour or size comes back on several Screens: change it once, and it changes everywhere |
| `images-and-fonts.md` | For images, icons, drawn shapes, or a font other than Inter |
