import guide from "./agent-browser-guide.json" with { type: "json" };

export const BROWSER_GUIDE_TOOL = "agent_browser_skills_get";
export const BROWSER_GUIDE_SPEC = {
  name: BROWSER_GUIDE_TOOL,
  description: "agent-browser's own guide to your browser: refs, reading, waiting, and what its errors mean. Read it once in a conversation before you start.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};

const WITH_YOUR_TOOLS = `The commands in this guide are your agent_browser tools and their flags are arguments: \`agent-browser click @e3\` is agent_browser_click with selector "@e3". A selector can also be CSS, text=Save or role=button[name="Save"]. You answer a dialog with agent_browser_dialog. What has no tool (sessions, connecting, installing, doctor, saved flows, WebMCP, logins, --ref and other skills) Tako does for you or doesn't offer: never run agent-browser in a shell.`;

export const browserGuide = () => ({ content: [{ type: "text", text: `${WITH_YOUR_TOOLS}\n\n${guide.text}` }], isError: false });
