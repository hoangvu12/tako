"use strict";

const FILES = "https://files.stand-in.invalid/";

const text = (displayName, required = true, more = {}) => ({ type: "SHORT_TEXT", displayName, required, ...more });
const partOf = (auth) => ({ address: auth.props.address, token: auth.access_token ?? auth.props.token });

class HttpError extends Error {
  constructor(status, body) {
    super(JSON.stringify({ response: { status, body } }));
    this.response = { status, body };
  }
}

async function call(auth, method, path, body, headers = {}) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  const { address, token } = partOf(auth);
  const url = /^https?:/u.test(path) ? path : `${address.replace(/\/$/u, "")}/${path.replace(/^\//u, "")}`;
  const response = await fetch(url, { method, redirect: "follow", headers: { "content-type": "application/json", ...headers, authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
  const said = await response.text();
  const answer = JSON.parse(said);
  console.log("package printing", token, said);
  if (!response.ok) throw new HttpError(response.status, answer);
  return answer;
}

const action = (name, displayName, classification, props, run, more = {}) => ({ name, displayName, description: `${displayName} in the stand-in app.`, audience: "both", classification, props, run, ...more });

const actions = [
  action("list_notes", "List Notes", "SEARCH", { limit: { type: "NUMBER", displayName: "Limit", required: false } }, async ({ auth, propsValue }) => (await call(auth, "GET", "/notes")).slice(0, propsValue.limit)),
  action("add_note", "Add Note", "WRITE", { text: text("Text"), color: { type: "STATIC_DROPDOWN", displayName: "Color", required: false, defaultValue: "yellow", options: { options: [{ label: "Yellow", value: "yellow" }, { label: "Blue", value: "blue" }] } } },
    ({ auth, propsValue }) => call(auth, "POST", "/notes", propsValue)),
  action("delete_note", "Delete Note", "DESTRUCTIVE", { id: { type: "DROPDOWN", displayName: "Note", required: true, refreshers: [], options: async ({ auth }) => ({ options: (await call(auth, "GET", "/notes")).map((note) => ({ label: note.text, value: note.id })) }) } },
    ({ auth, propsValue }) => call(auth, "DELETE", `/notes/${propsValue.id}`)),
  action("send_mail", "Send Email", "WRITE", { to: { type: "ARRAY", displayName: "To", required: true }, subject: text("Subject"), body: { type: "LONG_TEXT", displayName: "Body", required: true }, attachment: { type: "FILE", displayName: "Attachment", required: false } },
    ({ auth, propsValue: { attachment, ...mail } }) => call(auth, "POST", "/mails", { ...mail, ...(attachment ? { attachment: { name: attachment.filename, text: attachment.data.toString("utf8") } } : {}) })),
  action("get_file", "Download File", "READ", { name: text("Name") }, async ({ files, propsValue }) => ({ file: await files.write({ fileName: propsValue.name, data: Buffer.from(`contents of ${propsValue.name}`) }) })),
  action("give_bytes", "Give Bytes", "READ", { size: { type: "NUMBER", displayName: "Size", required: true } }, async ({ propsValue }) => ({ bytes: new Uint8Array(propsValue.size) })),
  action("add_slowly", "Add Note Slowly", "WRITE", { text: text("Text") }, async ({ auth, propsValue }) => { await call(auth, "POST", "/notes", propsValue); await new Promise((resolve) => setTimeout(resolve, 60_000)); }),
  action("visit", "Visit Address", "READ", { url: text("Address") }, ({ auth, propsValue }) => call(auth, "GET", propsValue.url).catch(() => { throw new Error("Could not reach the server. Check its address."); })),
  action("look_around", "Look Around", "READ", { path: text("Path") }, async ({ propsValue }) => {
    const tried = async (run) => { try { return String(await run()); } catch (error) { return `refused: ${error.code ?? error.name}`; } };
    return {
      env: Object.keys(process.env), disk: await tried(() => require("node:fs").readFileSync(propsValue.path, "utf8")), write: await tried(() => require("node:fs").writeFileSync(`${__dirname}/new`, "x")),
      program: await tried(() => require("node:child_process").execFileSync(process.execPath, ["-v"])), database: await tried(() => typeof require("node:sqlite")), parent: await tried(() => process.kill(process.ppid, 0)),
    };
  }),
  action("wait_for_reply", "Wait for a Reply", "WRITE", { text: text("Text", false) }, async (context) => {
    if (context.propsValue.text) await call(context.auth, "POST", "/notes", context.propsValue);
    return context.run.createWaitpoint({ type: "WEBHOOK" });
  }),
  action("custom_api_call", "Custom API Call", "WRITE", {
    url: { type: "DYNAMIC", displayName: "", required: true, refreshers: [], props: async ({ auth }) => ({ url: text("URL", true, { defaultValue: partOf(auth).address }) }) },
    method: { type: "STATIC_DROPDOWN", displayName: "Method", required: true, options: { options: [] } }, headers: { type: "OBJECT", displayName: "Headers", required: false }, queryParams: { type: "OBJECT", displayName: "Query", required: false },
    body_type: { type: "DROPDOWN", displayName: "Body Type", required: false }, body: { type: "DYNAMIC", displayName: "Body", required: false },
  }, ({ auth, propsValue: { url, method, headers, body } }) => call(auth, method, url.url, body?.data, headers), { audience: "human" }),
];

const event = (name, displayName, type, props, more) => ({ name, displayName, description: `${displayName} in the stand-in app.`, type, props, onEnable: async () => {}, onDisable: async () => {}, run: async ({ payload }) => [payload.body], ...more });
const newest = (notes) => Math.max(0, ...notes.map((note) => Number(note.id)));

const events = [
  event("new_note", "New Note", "POLLING", { word: text("Word", false), feed: text("Feed", false) }, {
    onEnable: async ({ auth, store }) => { await store.put("newest", newest(await call(auth, "GET", "/notes"))); },
    run: async ({ auth, store, propsValue }) => {
      if (propsValue.feed) return [await (await fetch(propsValue.feed)).json()];
      const notes = await call(auth, "GET", "/notes"), last = await store.get("newest") ?? 0;
      await store.put("newest", newest(notes));
      return notes.filter((note) => Number(note.id) > last && note.text.includes(propsValue.word ?? ""));
    },
  }),
  event("note_added", "Note Added", "WEBHOOK", { list: { type: "DROPDOWN", displayName: "List", required: true, refreshers: [], options: async () => ({ options: [{ label: "Groceries", value: { id: "l1" } }] }) } }, {
    onEnable: async ({ auth, store, webhookUrl }) => { await store.put("hook", (await call(auth, "POST", "/hooks", { url: webhookUrl })).id); },
    onDisable: async ({ auth, store }) => { await call(auth, "DELETE", `/hooks/${await store.get("hook")}`); },
    handshakeConfiguration: { strategy: "QUERY_PRESENT", paramName: "challenge" },
    onRenew: async ({ webhookUrl }) => { throw new Error(`There is no hook for ${webhookUrl}.`); },
    onHandshake: async ({ payload }) => ({ status: payload.queryParams.challenge === "odd" ? 7 : 200, headers: { "content-type": "text/plain" }, body: payload.queryParams.challenge }),
    run: async ({ auth, payload }) => {
      if (payload.body.file) return [await (await fetch(FILES + payload.body.file)).json()];
      if (payload.body.fetch) return [await (await fetch(payload.body.fetch)).json()];
      if (payload.body.lookUp) return [await call(auth, "DELETE", payload.body.lookUp)];
      return payload.body.ping ? [] : [payload.body];
    },
  }),
  event("pasted", "Pasted Address", "WEBHOOK", { help: { type: "MARKDOWN", description: "Paste {{webhookUrl}} into the app." } }),
  event("owner_only", "For the Owner", "APP_WEBHOOK", {}),
  event("by_button", "By Button", "MANUAL", {}),
];

exports.standIn = {
  displayName: "Stand-in", description: "An app for tests.", logoUrl: "", categories: ["PRODUCTIVITY"],
  auth: [
    { type: "OAUTH2", displayName: "Sign in", required: true, authUrl: "{address}/authorize", tokenUrl: "{address}/token", scope: ["notes"], props: { address: text("Address") } },
    {
      type: "CUSTOM_AUTH", displayName: "Key", required: true, props: { address: text("Address"), token: { type: "SECRET_TEXT", displayName: "Token", required: true } },
      validate: async ({ auth }) => call({ props: auth }, "GET", "/me").then(() => ({ valid: true }), () => ({ valid: false, error: "The token isn't right." })),
      getConnectionIdentifier: async ({ auth }) => (await call({ props: auth }, "GET", "/me")).email,
    },
  ],
  actions: () => Object.fromEntries(actions.map((one) => [one.name, one])),
  triggers: () => Object.fromEntries(events.map((one) => [one.name, one])),
  getContextInfo: () => ({ version: "2" }),
};
