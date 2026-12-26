// Real Settings controls against simulated backup endpoints in a disposable
// full-app browser. Archive encryption/restart are separate server tests.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { startUi, UI_E2E_ENABLED, UI_LAUNCH_MS, type LaunchedUi } from "./launched-ui.ts";
import { openAdvancedSettings, settled } from "./grok-nav.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
if (!UI_E2E_ENABLED) console.log("skipping workspace backup UI e2e: no agent-browser; set TAKO_UI_E2E=1 to install the pinned release");

describe("full backup Settings in the real renderer", () => {
  let launched: LaunchedUi | undefined;
  afterAll(async () => { await launched?.close(); });

  (UI_E2E_ENABLED ? it : it.skip)("uses passwords, a file preview and explicit replacement without leaking secrets", async () => {
    launched = await startUi();
    const { info, ui, evaluate, snapshot } = launched;
    const click = (name: string) => ui("click", "--name", name);
    const type = async (name: string, text: string) => {
      await expect.poll(snapshot).toContain(`textbox "${name}"`);
      await settled(ui);
      await click(name);
      // Select the focused native input. `ui type` appends and its focus
      // step collapses a selection, so clear via a real key first.
      await evaluate("(() => { const input = document.activeElement; if (!(input instanceof HTMLInputElement)) throw new Error('Expected focused input'); input.select(); return true; })()");
      await ui("press", "--keys", "Backspace");
      await ui("type", "--name", name, "--text", text);
    };

    // Only this page mocks the archive service. The server, Settings modal,
    // forms, validation, file input, React state and native link are real.
    await evaluate(`(() => {
      const originalFetch = window.fetch.bind(window);
      const originalClick = HTMLAnchorElement.prototype.click;
      window.backupFixture = { calls: [], pending: false, download: null };
      window.fetch = (input, init = {}) => {
        const path = String(input);
        if (!path.startsWith('/api/workspace-backup/')) return originalFetch(input, init);
        const fixture = window.backupFixture;
        const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
        fixture.calls.push({ path, body, rawFile: init.body instanceof File, type: init.headers?.['content-type'] });
        const reply = (value, status = 200) => Promise.resolve(new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } }));
        if (path.endsWith('/status')) return reply({ busy: false, pendingRestore: fixture.pending });
        if (path.endsWith('/export')) return reply({ id: 'download-stage', filename: 'fixture.takobackup' });
        if (path.endsWith('/upload')) return reply({ id: 'uploaded-file' });
        if (path.endsWith('/preview')) {
          if (body.password !== 'fixture password 123') return reply({ error: 'Fixture password rejected' }, 400);
          return reply({ id: 'validated-stage', summary: { format: 'tako.workspace-backup', version: 1, id: 'archive-id', createdAt: '2026-09-11T00:00:00Z', appVersion: '0.1.71', files: 12, directories: 4, bytes: 4321, bots: 3, groups: 2, threads: 7, messages: 21, warnings: ['Fixture warning: routines will be paused'], exclusions: ['Saved account credentials and connections', 'External CLI sign-ins', 'Remote VM disks'] } });
        }
        if (path.endsWith('/restore')) { fixture.pending = true; return reply({ restartRequired: true, restoreId: 'validated-stage' }); }
        return reply({ error: 'Unexpected fixture route' }, 404);
      };
      HTMLAnchorElement.prototype.click = function() {
        if (this.getAttribute('href')?.startsWith('/api/workspace-backup/download/')) { window.backupFixture.download = { href: this.getAttribute('href'), filename: this.download }; return; }
        return originalClick.call(this);
      };
      localStorage.setItem('tako-drafts', JSON.stringify({fixture: 'private fixture draft'}));
      localStorage.setItem('fixture-auth-token', 'must not export');
      localStorage.setItem('tako-webhook-credentials', 'fixture private URL must not export');
      return true;
    })()`);
    await expect.poll(snapshot, { timeout: 10_000 }).toContain('button "You"');
    await openAdvancedSettings(ui, "Backups");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Export full backup");
    expect(await snapshot()).toContain("Sign-ins and keys are left out. The password can't be recovered.");
    await ui("screenshot", "--out", join(ROOT, ".tako-scratch", "verify-evidence", "workspace-backup-settings.png"));
    // the passwords live in Export's own small dialog; Enter in its last field exports
    await click("Export full backup");
    await type("Backup password", "fixture password 123");
    await type("Confirm backup password", "fixture password 123");
    await ui("press", "--keys", "Enter");
    await expect.poll(() => evaluate("window.backupFixture.download"), { timeout: 10_000 }).toEqual({ href: "/api/workspace-backup/download/download-stage", filename: "fixture.takobackup" });
    expect(await evaluate("window.backupFixture.calls.find(call => call.path.endsWith('/export')).body.clientState['fixture-auth-token'] ?? null")).toBeNull();
    expect(await evaluate("window.backupFixture.calls.find(call => call.path.endsWith('/export')).body.clientState['tako-webhook-credentials'] ?? null")).toBeNull();
    expect(await evaluate("Object.values(localStorage).some(value => value.includes('fixture password 123'))")).toBe(false);

    // A File is delivered through the native input's change event. This
    // does not claim to automate the OS file-picker dialog.
    await evaluate(`(() => { const input = document.querySelector('[role=dialog] input[type=file]'); const transfer = new DataTransfer(); transfer.items.add(new File(['encrypted fixture bytes'], 'fixture.takobackup', { type: 'application/octet-stream' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await expect.poll(() => evaluate("document.querySelector('[role=dialog] input[autocomplete=off][type=password]')?.disabled")).toBe(false);
    await type("Password for this backup", "wrong password");
    await click("Check this file");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Fixture password rejected");
    expect(await evaluate("Array.from(document.querySelectorAll('button')).some(button => button.textContent === 'Replace everything here')")).toBe(false);
    await type("Password for this backup", "fixture password 123");
    await click("Check this file");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("In this backup");
    const replaceDisabled = () => evaluate("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Replace everything here')?.disabled");
    expect(await replaceDisabled()).toBe(true);
    expect(await snapshot()).toContain("Only restore backups you trust");
    await type("Type REPLACE to confirm", "replace");
    expect(await replaceDisabled()).toBe(true);
    await type("Type REPLACE to confirm", "REPLACE");
    expect(await replaceDisabled()).toBe(false);
    const evidence = join(ROOT, ".tako-scratch", "verify-evidence", "workspace-backup-preview.png");
    await ui("screenshot", "--out", evidence);
    await click("Replace everything here");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Fully quit Tako");
    expect(await evaluate("window.backupFixture.calls.find(call => call.path.endsWith('/restore')).body")).toEqual({ id: "validated-stage", confirmation: "REPLACE" });
    expect(await evaluate("window.backupFixture.calls.find(call => call.path.endsWith('/upload')).rawFile")).toBe(true);
    expect(await evaluate("localStorage.getItem('tako-pending-workspace-restore')")).toBe("validated-stage");
    console.log(JSON.stringify({ fixture: info, screenshot: evidence, archiveApi: "simulated; renderer controls real" }));
    expect(await launched.close()).toBe(0);
    expect(existsSync(info.dataDir)).toBe(false);
  }, UI_LAUNCH_MS + 120_000);
});
