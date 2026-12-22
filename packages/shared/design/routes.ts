const designs = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/designs`;

/** GET: `{ designs: DesignSummary[] }`, newest first. */
export const designsPath = designs;

/** GET: the Design. */
export const designPath = (botId: string, designId: string) => `${designs(botId)}/${encodeURIComponent(designId)}`;

/** GET: a picture a Design card names. It stays when the Design is deleted. */
export const designPicturePath = (botId: string, file: string) => `${designs(botId)}/pictures/${encodeURIComponent(file)}`;
