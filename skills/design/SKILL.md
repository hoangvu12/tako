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
- `export_design` saves one as pictures, SVG, a PDF or web pages among your files.

If one isn't in your tool list, look it up by its name. If it isn't found either, this bot's tool selection leaves it
out: tell the person. Drawing doesn't work in a group room: offer to do it in your own chat with them.

## How to work

How it looks and how you get there is up to you, unless they say: then do it their way. The guides hold sizes, facts and
mistakes to look for, not a style or a recipe. Ask first only when you can't tell what they want drawn. Everything they
left open is yours to decide, so decide something worth looking at.

The person watches while you draw, so:

- **Place first.** The first block puts the Screens you know of on the Canvas as empty frames, with name, size and
  background, about 100 pixels apart. The person sees what is coming.
- **Draw in pieces**, a Screen or a section per block, and end each with `TakeScreenshot` of what it drew. Look at the
  picture before you go on. A block starts fresh: what several blocks share, such as colours and small functions, goes
  at the top of each, or stays in the Design as named values and Shared parts.
- **Real content.** Write the actual names, numbers and sentences, in the language they use. What they told you goes in
  as they said it. A fact the piece needs and they left out, such as a price or a customer's name, gets a believable
  one, which you name in your last message. Not a phone number, a web address or an account: those can be somebody's,
  so put one that is plainly a stand-in. And not a figure about the real world, such as a statistic or the opening
  hours of a real place: look it up or leave it out. The same fact is the same on every Screen, and a total is the sum
  of its parts.
- **Look at the whole** before you say it is done, with `checking.md`, and fix what is broken.
- **Say it is done**: what you drew, what you decided for them and what you made up. The fixes on the way stay out of it.

For a change, read the part they mean, change only that, then look at the whole again. If you see something else worth
changing, say so and leave it. "The third one" is the third as they see it: row by row, from the left, as `Get()` lists
the Screens.

You start without a memory of your other Designs, so an idea that feels new may be the one you have every time.
`read_design` lists them and shows each as a picture. When nothing else decides a colour, a font or a layout, you can
write down some that are far apart and let `Math.random()` pick: once, in the block that places the Screens. Return what
came out and write it into the later blocks. An earlier Design for the same product does decide, unless they want a
new look: `read_design` has its exact values, and a new Design can start as its `copy`.

When they ask for options, put them side by side, each with a short name they can say back, such as 1a and 1b, and make
them differ in more than colour. Say in a few words what each is good for and what it gives up. The next round gets new
names, and the options from before stay where they are.

## References

A reference is a picture, a link or a Design they gave you, or one they asked you to find with the skills and tools you
have. Look at each as a picture before you draw; its title or description isn't enough. What you take from them is up to
you, unless they said. The words, names, logo and photos are those of the person's own product. When you found the
references yourself, say at the end which you used and what you took from each.

- A phone screenshot usually has 3 pixels for each one here: 1179 wide is 393, so 48 in the file is 16 in yours. A
  picture in search results can be a small version of the file.
- You can lay a reference on the Canvas, as an image in a Screen of its own as wide as yours. A picture of both then
  shows them at one scale, and the person can point at either. Delete it before you say it is done.
- For a new screen in a product that exists, its code has what a picture only suggests: the exact colours, fonts,
  corners and spacing in its theme or stylesheet, its icons and logo as files, and the words it uses. A picture of it
  running shows how they come together. Keep an odd value odd.

## Sharing the work

Threads you open with `start_thread` can draw in your Designs, at the same time as you and as each other. What they
draw shows on the card of the job. When a job has many Screens:

1. Place all the Screens yourself, then finish one of them, so the others can go by it.
2. Start a thread for each group of Screens that belong together. Its message has the Design's id, the names and ids of
   its Screens with the real content of each, the look, and the id of the finished Screen to go by. It changes no other
   Screen.
3. End your turn. Their results wake you. Look at the whole then, and fix where the parts differ.

A thread on another device (`device`) draws in your Designs the same way, with image files from that device too.

## Another bot's Design

To build, write or draw from a Design another bot made, read it: `read_design` with `bot`, and the Design's name or id.
Only its own bot can change it, so send a wish for a change to that bot. To go on from it yourself, start a copy:
`draw_design` with its id as `copy`. The copy is a Design of yours, and neither follows the other.

What you build from a Design in a project that exists uses that project's own components and named values. Words, sizes
and images are exact in the Design. A picture of your page beside one of the Screen, at the same width, shows what
differs.

## Guides

Open the ones this job needs, with `read_skill`, name `design` and the file.

| File | Read it |
|---|---|
| `commands.md` | Before your first block: every command and property, what each accepts, and examples |
| `app-screens.md` | For the screens of a phone, tablet or desktop app, a dashboard among them |
| `websites.md` | For a web page or a whole site |
| `slides.md` | For slides |
| `posters-and-banners.md` | For anything on paper, a banner, a cover, a picture for a post, a logo, an avatar or an app icon |
| `shared-parts.md` | For colours, sizes and pieces kept once in the Design, which change everywhere when you change them there |
| `images-and-fonts.md` | For images, maps, icons, drawn shapes, arrows, or a font other than Inter |
| `checking.md` | Before you say it is done |
| `export.md` | For a Design as files: pictures, SVG, a PDF, or web pages with their styles, images and fonts |

## Looks

Ten ready styles. You don't need one: open one when the person names it, or when you want a starting point to change as
you like.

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
