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

When they say how to go about it, do it their way. Otherwise this is what goes well. Ask first only when you can't tell
what they want drawn. Everything they left open is yours to decide.

1. **Plan.** Settle what it is for, who looks at it and where. Open the guide for its kind. Settle one look for the
   whole Design, from the references when there are any. Without them, make it fit this subject and no other: two or
   three colours with one accent, one or two fonts, four or five type sizes, one step for spacing. List the Screens
   with the real content of each. A name, count, price or date that appears twice is written down once in your plan, so
   it is the same on every Screen and a total is the sum of its parts.
2. **Place.** In the first block, put every planned Screen on the Canvas as an empty frame, with its name, size and
   background, in rows about 100 pixels apart. The person sees the whole plan at once.
3. **Draw.** Fill one Screen per block, or one section of a long one, so the person can follow. A block starts fresh,
   so keep the look as a few constants and small functions, and begin every block with the same ones. Write the
   actual names, numbers and sentences, in the language they use. What they told you goes in as they said it. A fact
   the piece needs and they left out, such as a place or a price, gets a believable one, which you name in your last
   message. End the block with `TakeScreenshot` of what it drew, and look at the picture before the next block.
4. **Look at the whole.** Open `checking.md` and go through the whole Design as it says, fix what you find and look
   again, until a full pass finds nothing.
5. **Say it is done**, in a sentence or two: what you drew and what you decided for them.

For a change, read the part they mean, change only that, then look at the whole again.

## References

A reference is a picture, a link or a Design they gave you, or one they asked you to find with the skills and tools you
have. Look at each as a picture before you draw; its title or description isn't enough. Take what makes it good: how it
is divided, what is large and what is quiet, the spacing, the letters, the colours. With several, take each thing from
the one that does it best, into one look. What they don't show, decide in their manner. The words, names, logo and
photos are those of the person's own product. When you found the references yourself, say at the end which you used.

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
| `app-screens.md` | For the screens of a phone, tablet or desktop app, a dashboard among them |
| `websites.md` | For a web page or a whole site |
| `slides.md` | For slides |
| `posters-and-banners.md` | For a poster, a flyer, a banner, a cover or a picture for a post |
| `images-and-fonts.md` | For images, icons, drawn shapes, or a font other than Inter |
| `checking.md` | Before you say it is done |

## Looks

Ten ready styles, for when you want a starting point. None is needed: what the person says and their references come
first, and a look you work out from the subject is as good. When they name one, draw the whole Design by it.

| File | Fits |
|---|---|
| `looks/clean.md` | tools people use every day, services that must be trusted at once, and anything where the content is the point |
| `looks/bold.md` | launches, events, sport, music, campaigns and brands that want to be noticed from across the street |
| `looks/elegant.md` | restaurants, hotels, fashion, jewellery, weddings, wine and anything sold on care and calm |
| `looks/playful.md` | things for children and families, games, snacks, parties, learning apps and brands that joke |
| `looks/technical.md` | developer tools, instruments, engineering, science, logistics, finance data and makers who are proud of how |
| `looks/editorial.md` | stories, reports, magazines, portfolios, food and travel, and brands that have something to say at length |
| `looks/dark.md` | night-time and premium things: music, film, games, bars, cars, cameras, and apps used in the dark |
| `looks/hand-drawn.md` | small makers, cafés, markets, schools, community notices, early ideas and anything that should feel made by a person |
| `looks/retro.md` | food and drink, record shops, barbers, diners, festivals, clothing and anything that trades on good old days |
| `looks/soft.md` | wellbeing, sleep, skin care, babies, therapy, journals, gentle finance and anything that should lower the pulse |
