import { useState } from "react";
import { Button } from "../components/atoms/Button";
import { productName } from "../lib/brand";

export function DesktopRefused({ relaunch }: { relaunch?: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  return (
    <main data-desktop-refused="" className="flex min-h-screen items-center justify-center bg-app px-6 text-ink">
      <div className="w-full max-w-[420px]">
        <h1 className="text-[20px] font-semibold">Your bots didn't open</h1>
        <p className="mt-1.5 text-[14px] leading-relaxed text-ink-secondary">{productName()} couldn't connect to its own server on this computer. Restarting the app fixes this.</p>
        {relaunch ? (
          <Button look="primary" size="card" busy={busy} busyLabel="Restarting…" onClick={() => { setBusy(true); void relaunch().catch(() => setBusy(false)); }} className="mt-5 w-full">{`Restart ${productName()}`}</Button>
        ) : null}
      </div>
    </main>
  );
}
