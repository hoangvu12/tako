const listeners = [];
const answers = {
  "computer-use/state": () => ({ unavailable: null }),
  "computer-use/default-browser": () => ({ program: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" }),
  "computer-use/small-picture": ({ picture }) => ({ jpeg: picture }),
  "computer-use/begin": () => "go",
  "computer-use/point": ({ x, y }) => ({ display: "1", x, y }),
  "computer-use/end": () => "ended",
  "computer-use/done": () => null,
};
const tells = (data) => queueMicrotask(() => { for (const listener of listeners) listener({ data }); });

Object.defineProperty(process, "parentPort", {
  value: {
    on(event, listener) {
      listeners.push(listener);
      if (listeners.length === 1) tells({ type: "tako:saved-secrets-key", unavailable: true });
    },
    postMessage({ type, requestId, command, input }) {
      if (type === "tako:desktop-commands-wanted") tells({ type: "tako:desktop-commands", commands: Object.keys(answers) });
      if (type === "tako:desktop-command") tells({ type: "tako:desktop-command-result", requestId, ok: true, state: answers[command](input) });
    },
  },
});
