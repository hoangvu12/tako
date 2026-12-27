import { typedOpenCodeModel } from "../../../../packages/shared/opencode-model-id.ts";
import { withoutJsonComments, withoutTrailingCommas } from "../../setup-import.ts";
import { record } from "./config-options.ts";

export function editOpenCodeConfigContent(env: Record<string, string | undefined>, edit: (config: Record<string, unknown>) => Record<string, unknown>): void {
  let config: Record<string, unknown> = {};
  if (env.OPENCODE_CONFIG_CONTENT?.trim()) {
    try {
      const parsed = record(JSON.parse(withoutTrailingCommas(withoutJsonComments(env.OPENCODE_CONFIG_CONTENT))));
      if (!parsed) return;
      config = parsed;
    } catch {
      return;
    }
  }
  env.OPENCODE_CONFIG_CONTENT = JSON.stringify(edit(config));
}

/** The OpenCode id of a model typed by hand, declared to OpenCode for this process; undefined for any other id.
 * OpenCode (1.19.4) refuses `session/set_config_option` for a model its catalog lacks ("model not found"), merges
 * OPENCODE_CONFIG_CONTENT over its other config, and adds a model listed under a provider's `models` to that provider. */
export function declareTypedOpenCodeModel(env: Record<string, string | undefined>, savedId: string): string | undefined {
  const model = typedOpenCodeModel(savedId);
  if (!model) return undefined;
  const separator = model.indexOf("/");
  const providerId = model.slice(0, separator);
  editOpenCodeConfigContent(env, (config) => {
    const providers = record(config.provider) ?? {};
    const provider = record(providers[providerId]) ?? {};
    const models = record(provider.models) ?? {};
    return { ...config, provider: { ...providers, [providerId]: { ...provider, models: { [model.slice(separator + 1)]: {}, ...models } } } };
  });
  return model;
}
