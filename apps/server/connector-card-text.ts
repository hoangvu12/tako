import { serverLine } from "./server-lines.ts";

const oneLine = (text: string | undefined) => text?.replace(/\s+/g, " ").trim() ?? "";

export function connectorCardText(label: string, alias?: string, language?: string): string {
  const app = oneLine(label) || serverLine(language, "server.connect.thisApp");
  const account = oneLine(alias);
  return account ? serverLine(language, "server.connect.cardAs", { app, account }) : serverLine(language, "server.connect.card", { app });
}

export function connectorCardDescription(label: string, alias: string | undefined, language: string | undefined): string {
  return alias ? serverLine(language, "server.connect.descriptionAs", { app: label, account: alias })
    : serverLine(language, "server.connect.description", { app: label });
}
