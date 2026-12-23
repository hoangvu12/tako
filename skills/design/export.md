# Exporting

`export_design` saves a Design as files in a new folder of yours and answers with their paths.

- `design` takes its id or name, with `bot` when it is another bot's.
- `node` is one Screen, or for a picture or an SVG any part of one. Without it you get every Screen: a file for each, or
  one PDF.
- `format` is `png`, `jpeg`, `webp`, `svg`, `pdf` or `html`.
- `scale`, for `png`, `jpeg` and `webp`, is 1, 2 or 3: a Screen 390 wide becomes 390, 780 or 1170 pixels wide.

Nothing is written over: each export has a folder of its own, and a change to the Design needs a new export.

## Pictures

A file has the name of its Screen, such as `trip.png`, or `trip@2x.png` at scale 2. In PNG and WebP, what has no
background stays see-through; in JPEG it is white. A part of a Screen comes without what lies behind it, with its shadow
around it.

`attach_file` puts one picture in the chat.

## SVG

A file for one Screen or one part of it, such as a logo or an icon, sharp at every size. Letters are outlines, so it
looks the same where the font is missing, and nobody can change the words in it. Images are inside the file. What SVG
can't hold is in it as a picture, and the answer says so.

`attach_file` doesn't take an SVG. To give the person one, tell them to open the Design and save it with the export button
at the top right. It exports whole Screens, so give a logo or an icon a Screen of its own.

## PDF

One file with a page for each Screen, in the order they lie on the Canvas, left to right and top to bottom. With `node`,
one page.

- A page is as large as its Screen, 96 pixels to the inch: 794 x 1123 is A4, 816 x 1056 is US Letter.
- Text can be selected and searched, and letters and shapes stay sharp at every size. An image has the pixels it has in
  the Design. What lies blurred behind glass (`backdropFilter`) is a picture.
- `attach_file` puts it in the chat.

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
