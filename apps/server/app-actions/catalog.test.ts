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

  it("pins every file of every app to a hash", () => {
    const loose = catalog.apps.flatMap((app) => app.files).filter((file) => !file.url.startsWith("https://registry.npmjs.org/") || !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(file.integrity));
    expect(loose).toEqual([]);
  });
});
