/** Never lists what the bot could have called instead: enumerating adjacent grants teaches the model to probe. */
export function connectorRefusalText(tool: string): string {
  return `"${tool}" is not granted to this bot. This call was not performed. Ask the person to grant it in Tako if they want it run.`;
}

export function connectorScopeRefusalText(reason: "app" | "write", bot: string, app: string, tool: string): string {
  return reason === "app"
    ? `Tako did not run this: ${bot} has not been given access to ${app}. Ask the user to allow it under the bot's Access settings, and do not retry.`
    : `Tako did not run this: ${app} is read-only for ${bot}, and ${tool} would write to it. Ask the user before trying again.`;
}
