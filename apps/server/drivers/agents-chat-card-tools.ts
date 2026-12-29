import { APP_TOOL_DEFINITIONS } from "./agents-app-tools.ts";
import { UI_TOOL_DEFINITIONS } from "./agents-ui-tools.ts";

export const CHAT_CARD_TOOL_DEFINITIONS = [...APP_TOOL_DEFINITIONS, ...UI_TOOL_DEFINITIONS];
