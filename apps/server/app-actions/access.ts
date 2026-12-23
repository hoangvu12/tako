import type { CatalogApp } from "./catalog.ts";
import type { AppAccess, AppCredentials } from "./contract.ts";

const RENEWAL_SECRETS = /^(?:refresh_token|client_secret|code|code_verifier)$/u;

function withoutRenewalSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutRenewalSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !RENEWAL_SECRETS.test(key)).map(([key, inner]) => [key, withoutRenewalSecrets(inner)]));
}

const given = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== ""));

export function accessFor(app: CatalogApp, credentials: AppCredentials): AppAccess {
  if (credentials.way === "sign-in") {
    const tokens = withoutRenewalSecrets(credentials.tokens) as Record<string, unknown>;
    return { ...tokens, type: "CLOUD_OAUTH2", data: tokens.data ?? tokens, props: { ...app.signInDefaults, ...given(credentials.values) } };
  }
  const values = { ...app.keyDefaults, ...given(credentials.values) };
  if (app.keyAuthType === "SECRET_TEXT") return { type: "SECRET_TEXT", secret_text: values.secret_text };
  if (app.keyAuthType === "BASIC_AUTH") return { type: "BASIC_AUTH", username: values.username, password: values.password };
  return app.keyAuthType === "CUSTOM_AUTH" ? { type: "CUSTOM_AUTH", props: values } : {};
}
