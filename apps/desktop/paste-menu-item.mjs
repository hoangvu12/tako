export async function pasteMenuItem(params, clipboard, webContents) {
  let attachment = false;
  if (params.isEditable && !params.editFlags.canPaste) {
    try {
      // Finder may supply file URLs, not bitmap bytes; Chromium decodes, and nothing here reads files or sends clipboard data.
      attachment = (await clipboard.read()).some(({ types }) =>
        types.some((type) => type === "text/uri-list" || type.startsWith("image/"))
      );
    } catch {}
  }
  return {
    label: "Paste",
    enabled: params.isEditable && (params.editFlags.canPaste || attachment),
    // macOS controls enabled state for native roles, so only the attachment fallback invokes paste explicitly.
    ...(attachment ? { click: () => webContents.paste() } : { role: "paste" }),
  };
}
