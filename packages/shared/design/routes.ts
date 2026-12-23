const designs = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/designs`;

/** GET: `{ designs: DesignSummary[] }`, newest first. */
export const designsPath = designs;

/** GET: the Design. PATCH `{ name }`: renames it and answers with its DesignSummary. DELETE: deletes it. All answer 404 once it is deleted. */
export const designPath = (botId: string, designId: string) => `${designs(botId)}/${encodeURIComponent(designId)}`;

/** GET: a picture that a Design card or a DesignSummary names. The one of a card stays when the Design is deleted. */
export const designPicturePath = (botId: string, file: string) => `${designs(botId)}/pictures/${encodeURIComponent(file)}`;

/** GET: an image or a font that nodes of the bot's Designs name. What a name stands for never changes. */
export const designFilePath = (botId: string, file: string) => `${designs(botId)}/files/${encodeURIComponent(file)}`;

/** POST a DesignExportRequest: starts an export and answers with its DesignExport. */
export const designExportsPath = (botId: string, designId: string) => `${designPath(botId, designId)}/exports`;

/** GET: the DesignExport. DELETE: cancels it. Both answer 404 once it is gone, a while after it was made. */
export const designExportPath = (botId: string, designId: string, exportId: string) => `${designExportsPath(botId, designId)}/${encodeURIComponent(exportId)}`;

/** GET: the file that was made, one picture or a zip. */
export const designExportFilePath = (botId: string, designId: string, exportId: string) => `${designExportPath(botId, designId, exportId)}/file`;
