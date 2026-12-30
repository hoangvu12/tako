"use strict";

const { address, label, tools } = require("./app.json");

const tokenIn = (auth) => auth.access_token ?? auth.secret_text ?? auth;

async function asks(auth, path, input) {
  const response = await fetch(address + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokenIn(auth)}` }, body: JSON.stringify(input) });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(JSON.stringify({ response: { status: response.status, body } })), { response: { status: response.status, body } });
  return body;
}

const who = (auth) => asks(auth, "/me", {});
const getConnectionIdentifier = async ({ auth }) => (await who(auth)).email;

const text = { type: "SHORT_TEXT", displayName: "Text", required: false };
const fieldNamed = (name) => name.endsWith("[]") ? [name.slice(0, -2), { type: "ARRAY", displayName: name.slice(0, -2), required: false }] : [name, { ...text, displayName: name }];
const somethingNew = {
  name: "something_new", displayName: "Something New", description: "Something new came.", type: "POLLING", props: {},
  onEnable: async ({ auth, store }) => { await store.put("seen", (await asks(auth, "/news", {})).length); },
  onDisable: async () => {},
  run: async ({ auth, store }) => {
    const news = await asks(auth, "/news", {}), seen = await store.get("seen");
    await store.put("seen", news.length);
    return news.slice(seen);
  },
};
const callByHand = {
  name: "custom_api_call", displayName: "Custom API Call", description: "Calls any page of the app.", audience: "human", classification: "WRITE",
  props: { url: { type: "DYNAMIC", props: async () => ({ url: { ...text, defaultValue: address } }) }, method: text, headers: text, queryParams: text, body_type: text, body: text },
  run: ({ auth, propsValue: { method, url } }) => asks(auth, "/tools/custom_api_call", { method, page: url.url }),
};

exports.pretendApp = {
  displayName: label, description: "A pretend app.", logoUrl: "", categories: ["PRODUCTIVITY"],
  auth: [
    { type: "OAUTH2", displayName: "Sign in", required: true, authUrl: "https://pretend.example/sign-in", tokenUrl: "https://pretend.example/token", scope: ["all"], getConnectionIdentifier },
    {
      type: "SECRET_TEXT", displayName: "Key", required: true,
      validate: ({ auth }) => who(auth).then(() => ({ valid: true }), () => ({ valid: false, error: "The app does not know this key." })),
      getConnectionIdentifier,
    },
  ],
  actions: () => ({ custom_api_call: callByHand, ...Object.fromEntries(Object.entries(tools).map(([name, { does, takes }]) => [name, {
    name, displayName: name, description: name, audience: "both", classification: does === "reads" ? "READ" : "WRITE",
    props: Object.fromEntries(takes.map(fieldNamed)),
    run: ({ auth, propsValue }) => asks(auth, `/tools/${name}`, propsValue),
  }])) }),
  triggers: () => ({ something_new: somethingNew }),
  getContextInfo: () => ({ version: "2" }),
};
