import type { ConnectorToolGrant } from "../../packages/shared/wire.ts";

export interface ConnectorDenial {
  tool: string;
  /** null when the name carries no service prefix at all. */
  service: string | null;
  /** the service is granted but the exact tool is not on its list. */
  onGrantedService: boolean;
}

export interface ConnectorVerdict {
  allowed: boolean;
  legacy: boolean;
  denials: ConnectorDenial[];
  rule: string;
}

/** The prefix of an upper-snake action name before the first underscore, lowercased (GMAIL_SEND_EMAIL → gmail); no underscore, no service. */
export function serviceSlugFor(tool: string): string | null {
  const underscore = tool.indexOf("_");
  if (underscore <= 0) return null;
  return tool.slice(0, underscore).toLowerCase();
}

/** Real slugs may contain underscores (bland_ai), so the longest matching candidate wins over the plain split. */
export function serviceSlugForCandidates(tool: string, candidates: readonly string[]): string | null {
  let match: string | null = null;
  for (const candidate of candidates) {
    if (tool.startsWith(candidate.toUpperCase() + "_") && (match === null || candidate.length > match.length)) {
      match = candidate;
    }
  }
  return match;
}

/** No record is the legacy all-tools bot; a record, even empty, allows only what it names. Service keys are own properties
 * only, so CONSTRUCTOR_X never matches an inherited property. Empty `candidates` (catalog unreachable) degrades open. */
export function evaluateConnectorTools(
  names: string[],
  grants: Record<string, ConnectorToolGrant> | undefined,
  candidates: readonly string[] = [],
): ConnectorVerdict {
  if (grants === undefined) {
    return { allowed: true, legacy: true, denials: [], rule: "composio" };
  }
  const denials: ConnectorDenial[] = [];
  let rule = "";
  for (const tool of new Set(names)) {
    const service = serviceSlugForCandidates(tool, candidates) ?? serviceSlugFor(tool);
    const grant = service !== null && Object.hasOwn(grants, service)
      ? grants[service]
      : undefined;
    if (grant && (grant.tools === "*" || grant.tools.includes(tool))) {
      if (!rule) rule = "connectorTools." + service;
      continue;
    }
    denials.push({ tool, service, onGrantedService: Boolean(grant) });
  }
  return { allowed: denials.length === 0, legacy: false, denials, rule };
}

/** Never lists what the bot could have called instead: enumerating adjacent grants teaches the model to probe. */
export function connectorRefusalText(denials: ConnectorDenial[]): string {
  const named = denials.map((denial) => '"' + denial.tool + '"').join(", ");
  const one = denials.length === 1;
  return [
    named + " " + (one ? "is" : "are") + " not granted to this bot.",
    "This call was not performed.",
    "Ask the person to grant " + (one ? "it" : "these tools") + " in Takodachi if they want " + (one ? "it" : "them") + " run.",
  ].join(" ");
}

export function connectorScopeRefusalText(reason: "app" | "write", bot: string, app: string, tool: string): string {
  return reason === "app"
    ? `Takodachi did not run this: ${bot} has not been given access to ${app}. Ask the user to allow it under the bot's Access settings, and do not retry.`
    : `Takodachi did not run this: ${app} is read-only for ${bot}, and ${tool} would write to it. Ask the user before trying again.`;
}
