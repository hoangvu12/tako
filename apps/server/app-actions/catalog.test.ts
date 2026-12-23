import { describe, expect, it } from "vite-plus/test";

import { APP_MAIL_ACTIONS } from "../../../packages/shared/app-mail.ts";
import { MESSAGE_REVIEW_SLUGS } from "../../../packages/shared/message-review.ts";
import { builtInCatalog } from "./catalog.ts";

const catalog = builtInCatalog();
const listed = new Set(Object.entries(catalog.actions).flatMap(([app, actions]) => actions.map((action) => `${app}/${action.name}`)));

describe("the list of apps", () => {
  it("has every action the mail and message cards know by name", () => {
    const known = [...APP_MAIL_ACTIONS, ...MESSAGE_REVIEW_SLUGS.filter((slug) => slug.includes("/"))];
    expect(known.filter((name) => !listed.has(name))).toEqual([]);
  });

  it("has no action that calls whatever a bot writes, but the ones marked as a direct API call", () => {
    const free = Object.entries(catalog.actions).flatMap(([app, actions]) => actions.filter((action) => !action.raw && /custom (?:api call|action|graphql)|raw graphql/iu.test(action.label)).map((action) => `${app}/${action.name}`));
    expect(free).toEqual([]);
  });

  it("counts for each app the actions it has", () => {
    expect(catalog.apps.filter((app) => app.actions !== catalog.actions[app.id]!.length).map((app) => app.id)).toEqual([]);
  });

  it("offers no service account or private key where the app has a sign-in", () => {
    const both = catalog.apps.filter(({ ways }) => ways.some((way) => way.kind === "sign-in") && ways.some((way) => way.kind === "key" && way.fields.some((field) => /service ?account|private ?key/iu.test(field.label))));
    expect(both.map((app) => app.id)).toEqual([]);
  });

  it("pins every file of every app to a hash", () => {
    const loose = catalog.apps.flatMap((app) => app.files).filter((file) => !file.url.startsWith("https://registry.npmjs.org/") || !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(file.integrity));
    expect(loose).toEqual([]);
  });
});
