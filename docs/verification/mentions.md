# Mention highlighting

Launch a disposable fake-engine server and the real chat view:

```sh
node --experimental-strip-types scripts/verify-mentions.ts
```

Open the printed `previewUrl`. The fixture creates Atlas, Juniper and a
Japanese-named bot, and opens Atlas's chat. It uses the real StoreProvider,
Composer and ChatView. No live account, provider, or user data is used. Ctrl-C
stops the fixture servers and removes their temporary data directory.

`--bot-mentions` scripts the fake CLI so Atlas's first reply mentions the other
bots; later replies are plain, which bounds the handoffs.

## QA inventory

| Path | Check | Evidence |
| --- | --- | --- |
| Composer | Type `@Jun`, choose Juniper with Tab, append ordinary text, send with Enter | The selected name stays highlighted in the draft and in the sent bubble; the chat settles |
| Candidate keyboard controls | Type `@`, move with ArrowDown, select the Japanese name with Enter; Escape dismisses the picker | The native textarea keeps the selected name and caret |
| Negative matches | Enter `me@Juniper.test @Ghost @Juniper2 @調査担当 確認して` | Only the Japanese bot is highlighted |
| Own name and everyone | Enter `@everyone @Atlas @Juniper` in Atlas's chat | Only Juniper is highlighted |
| Long draft | Paste 12 lines, scroll inside the textarea and edit at the end | Mirror and textarea widths, wrapped heights and scroll offsets agree |
| Right-to-left lines | Mix Arabic, English and Hebrew lines | Each line follows the textarea's own direction |
| Responsive draft | Resize from desktop to 390px with a draft of several mentions | Mirror and textarea measure the same height |
| Skins | Switch Dark → Light → Dark | Names remain legible in the composer and sent bubbles |
| Bot identity colors | Compare Juniper and Atlas with their avatars | Each mention uses its bot's own color |
| Markdown | Run the ChatMarkdown tests | Prose, lists and tables highlight known names; code, links and HTML safety are preserved |

The fixture verifies browser renderer behavior and fake-engine message handling.
It does not establish packaged Electron, Safari, operating-system IME candidate
windows, or real-provider delegation behavior. Mention decoration uses the current
roster; historical names no longer in that roster stay plain text.
