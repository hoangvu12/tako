export const APP_TOOL_DEFINITIONS = [
  {
    name: "show_html",
    description:
      "Show a small self-contained web page in this chat, where the person can point at a part to change: a mini app, a game, a chart, a calculator, a report. For a form or things to tick use show_ui instead, and for plain data a markdown table. Send `html`, one HTML document or fragment with inline style and script, or `jsx`, one React component file with a default export: it can import react, lucide-react icons, echarts, and <Chart option> and useTheme from \"tako\", and style with Tailwind classes. Or send `path`, a folder in your working folder with index.html and its files (scripts, data, csv or parquet, images; up to 5 MB). " +
      "Check a new page or a big change first: with check, only you see it, as a picture at chat and phone width with its height, errors and a page_id. Repair it with page_id and edits, then show it with page_id; never write it twice. A small change goes straight to the chat. " +
      "It runs in a locked sandbox: no network requests (a folder page may fetch its own files), cookies, storage, popups or form posts. Scripts, styles and fonts load only from cdnjs.cloudflare.com, cdn.jsdelivr.net, unpkg.com and Google Fonts; images must be data: URLs or come from those CDNs. " +
      "It starts in the person's theme, right on the chat's background, as wide as the chat's cards and as tall as its content. Use its CSS variables: --color-text-primary, -secondary, -success, -warning, -danger; --color-background-primary, -tertiary; --color-border-primary; --color-accent, with --color-accent-ink on it; --color-chart-1 to -6; --border-radius-sm to -lg; --font-sans, --font-mono. A canvas redraws on the window event tako:theme. Add no page background, outer card, border, banner title or side padding, unless it wants its own look, like a game or poster; a box inside that needs a background gets padding and round corners. It must fit a phone (328 px); vh or height: 100% on the page makes it scroll inside itself. " +
      "In the page, tako.send(text) sends text as the person's next message (only after they click in it), tako.open(url) opens a link, and tako.setContext(text) tells you what they see, with their next message. At most 256 KB. To replace a page you showed, in place, pass its app_id with edits, page_id or a new page; it reloads, so anything the person did in it is lost. Never put secrets in it.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        check: { type: "boolean", description: "True: only you see the page." },
        html: { type: "string" },
        jsx: { type: "string", description: "Instead of html." },
        path: { type: "string", description: "Instead of html: a folder, or an .html file." },
        page_id: { type: "string", description: "Instead of html: the page a check returned." },
        edits: {
          type: "array",
          description: "Changes to the page of page_id or app_id; not for a folder.",
          items: {
            type: "object", additionalProperties: false, required: ["old", "new"],
            properties: { old: { type: "string", description: "Exact text, in the page once." }, new: { type: "string" } },
          },
        },
        title: { type: "string", description: "One line, at most 80 characters; a new page needs one." },
        height: { type: "number", description: "Optional starting height in pixels, 80 to 720." },
        fallback_text: { type: "string", description: "Optional plain-text version for clients that cannot show pages." },
        app_id: { type: "string", description: "Only to replace a page you showed: the id it returned." },
      },
    },
  },
];
