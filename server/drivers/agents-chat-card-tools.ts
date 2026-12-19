// The tools that put something the person sees into the chat: widgets and pages shown inline.
import { APP_TOOL_DEFINITIONS } from "./agents-app-tools.ts";
import { UI_TOOL_DEFINITIONS } from "./agents-ui-tools.ts";
import { WIDGET_TOOL_DEFINITIONS } from "./agents-widget-tools.ts";

export const CHAT_CARD_TOOL_DEFINITIONS = [...WIDGET_TOOL_DEFINITIONS, ...APP_TOOL_DEFINITIONS, ...UI_TOOL_DEFINITIONS];
