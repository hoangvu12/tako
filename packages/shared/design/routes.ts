const designs = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/designs`;

/** GET: `{ designs: DesignSummary[] }`, newest first. */
export const designsPath = designs;

/** GET: the Design. PATCH `{ name }`: renames it and answers with its DesignSummary. DELETE: deletes it. All answer 404 once it is deleted. */
export const designPath = (botId: string, designId: string) => `${designs(botId)}/${encodeURIComponent(designId)}`;

/** GET: a picture that a Design card or a DesignSummary names. The one of a card stays when the Design is deleted. */
export const designPicturePath = (botId: string, file: string) => `${designs(botId)}/pictures/${encodeURIComponent(file)}`;

/** GET: an image or a font that nodes of the bot's Designs name. What a name stands for never changes. */
export const designFilePath = (botId: string, file: string) => `${designs(botId)}/files/${encodeURIComponent(file)}`;
