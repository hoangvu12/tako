"use strict";

const { id, label, account, actions } = require("./actions.json");

const TYPES = { "[]": "ARRAY", "?": "CHECKBOX", "#": "NUMBER" };
const propsOf = (fields) => Object.fromEntries(fields.map((field) => {
  const mark = /(?:\[\]|[?#])$/u.exec(field)?.[0] ?? "", name = field.slice(0, field.length - mark.length);
  return [name, { type: TYPES[mark] ?? "SHORT_TEXT", displayName: name, required: false }];
}));

async function ask(auth, method, path, body) {
  const response = await fetch(auth.props.address + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${auth.props.address}` }, body: body && JSON.stringify(body) });
  const said = await response.json();
  if (!response.ok) throw Object.assign(new Error(said.error), { response: { status: response.status, body: said } });
  return said;
}

const raw = {
  url: { type: "DYNAMIC", displayName: "", required: true, refreshers: [], props: async ({ auth }) => ({ url: { type: "SHORT_TEXT", displayName: "URL", required: true, defaultValue: auth.props.address } }) },
  method: { type: "STATIC_DROPDOWN", displayName: "Method", required: true, options: { options: [] } }, headers: { type: "OBJECT", displayName: "Headers", required: false },
  queryParams: { type: "OBJECT", displayName: "Query", required: false }, body_type: { type: "DROPDOWN", displayName: "Body Type", required: false }, body: { type: "DYNAMIC", displayName: "Body", required: false },
};

const actionOf = (one) => [one.name, one.raw
  ? { name: one.name, displayName: one.label, description: one.label, props: raw, run: ({ auth, propsValue: { url, method, body } }) => ask(auth, "POST", `/run/${id}/${one.name}`, { method, path: url.url, body: body?.data }) }
  : { name: one.name, displayName: one.label, description: one.label, props: propsOf(one.fields), run: ({ auth, propsValue }) => ask(auth, "POST", `/run/${id}/${one.name}`, propsValue) }];

exports.app = {
  displayName: label, description: label, logoUrl: "", categories: [],
  auth: { type: "CUSTOM_AUTH", displayName: "Key", required: true, props: { address: { type: "SHORT_TEXT", displayName: "Address", required: true } }, getConnectionIdentifier: async () => account ?? undefined },
  actions: () => Object.fromEntries(actions.map(actionOf)),
  getContextInfo: () => ({ version: "2" }),
};
