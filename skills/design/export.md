# Exporting

`export_design` saves a Design as files in a new folder of yours and answers with their paths.

- `design` takes its id or name, with `bot` when it is another bot's.
- `node` is one Screen, or for a picture any part of one. Without it you get a file for every Screen.
- `format` is `png`, `jpeg`, `webp` or `html`.
- `scale`, for pictures, is 1, 2 or 3: a Screen 390 wide becomes 390, 780 or 1170 pixels wide.

Nothing is written over: each export has a folder of its own, and a change to the Design needs a new export.

## Pictures

A file has the name of its Screen, such as `trip.png`, or `trip@2x.png` at scale 2. In PNG and WebP, what has no
background stays see-through; in JPEG it is white. A part of a Screen comes without what lies behind it, with its shadow
around it.

`attach_file` puts one picture in the chat. A sheet for a print shop is a picture at scale 3, which is 288 dots per
inch.

## Web pages

Each Screen is a page of its own, named after it, with the styles they share in `styles.css` and the images and fonts in
`files/`. One Screen alone is `index.html`. They open without a network.

- Rows, columns and grids stay what they are in the Design, and text stays text. Class names, landmarks and headings
  come from the names of the nodes: `Header`, `Footer`, `Nav`, `Tab bar`, `Primary button`, `Page title`.
- Named values are filled in and Shared parts written out in each place: the CSS has no variables.
- An image that came as an SVG is an SVG here too, unless it has letters in it: then it is a PNG.
- A page is as wide as its Screen. It has no links, no scripts and no second layout for a phone: those you write.
- Printed, a page is one sheet of its Screen's size, 96 pixels to the inch, in its colours.
- `show_html` with the folder as `path` shows the page of one Screen in the chat. The folder of several Screens has no
  `index.html`, so export the one to show with `node`.
- `attach_file` takes no web page, SVG or folder. The person can save the pages as one file themselves, with the
  button at the top right of the open Canvas.
