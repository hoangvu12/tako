import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ConnectorCard } from "../../apps/web/src/components/ConnectorCard";
import { ConnectAppsHost, openConnectApps } from "../../apps/web/src/components/connect-apps";
import { StoreProvider, type Message } from "../../apps/web/src/state/store";
import { applySkin, readSkin } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";

// Only the disposable OAuth recipe serves this entry; production components
// stay mounted, while these controls simulate a server card update/deletion.
function Preview() {
    const [target, setTarget] = useState(1);
  const [status, setStatus] = useState<"required" | "authorizing" | "failed">("required");
  const [error, setError] = useState<string | undefined>();
  const [showCard, setShowCard] = useState(true);
  const message: Message = {
    id: `connector-${target}`, role: "bot", kind: "connector", at: 1,
    connector: { slug: "gmail", label: "Gmail", description: "Synthetic mail account", status, resumeKey: "fixture", ...(error ? { error } : {}) },
  };
  return <main className="mx-auto max-w-4xl space-y-6 p-8">
    <nav className="flex flex-wrap gap-4">
      <button onClick={() => openConnectApps()}>Settings Apps</button>
      <button onClick={() => setStatus("authorizing")}>Card authorizing</button>
      <button onClick={() => setStatus("failed")}>Card failed</button>
      <button onClick={() => { setStatus("failed"); setError("Add an account alias so the existing connection is not replaced"); }}>Card needs label</button>
      <button onClick={() => { setTarget((current) => current + 1); setStatus("required"); setError(undefined); setShowCard(true); }}>Replace card target</button>
      <button onClick={() => setShowCard(false)}>Remove card</button>
    </nav>
    {showCard && <ConnectorCard botId="fixture-bot" threadId={`thread-${target}`} message={message} />}
    <ConnectAppsHost />
  </main>;
}

applySkin(readSkin());
createRoot(document.getElementById("root")!).render(<StoreProvider><Preview /></StoreProvider>);
