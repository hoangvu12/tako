import { createRoot } from "react-dom/client";
import { McpServersPanel } from "../../apps/web/src/components/organisms/connect-apps/McpServersPanel";
import { StoreProvider } from "../../apps/web/src/state/store";
import { applySkin, readSkin } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";

applySkin(readSkin());
createRoot(document.getElementById("root")!).render(
  <StoreProvider><main className="mx-auto max-w-4xl p-8"><McpServersPanel /></main></StoreProvider>,
);
