# Engine library: onboarding and Settings

Use the actual renderer with sample engine statuses and a disposable server:

```sh
node --experimental-strip-types scripts/verify-engines-ui.ts
```

Open its printed `previewUrl`. The bottom toolbar switches between the real
Settings modal and onboarding, applies the app's Midnight/Atelier skins, and
toggles a synthetic Antigravity connection. **Onboarding preview** opens the
welcome flow directly at the engines beat. Provider install, sign-in, path-save, and
account-management requests are rejected by fixture-only middleware; no real
provider login or user configuration is involved. A rejected setup request is
useful for checking error presentation, not evidence that provider auth works.
Icon updates are the exception: fixture middleware stores them only in the
synthetic instances for the lifetime of the preview process.
**Toggle sample ChatGPT plan** changes only the synthetic account state; it
does not sign in or contact OpenAI.
Vite's generated source cache stays in the checkout's ignored
`.tako-scratch/engine-preview-vite` directory; fixture accounts, home, and app data
remain disposable. Keeping these separate prevents late cache writes from
recreating a removed fixture directory.

## Checks

1. Settings → Models lists the connected AIs under **Your AI**, each row opening
   that AI's own page. The others are cards under **Connect an AI**, with the ones
   that have no card behind **Other AIs**; onboarding uses one compact
   list with status pills and collapsed setup rows. Both retain provider marks and
   the selected skin's colors. At 390px there is no horizontal page overflow, and
   onboarding Continue and Settings Close remain reachable while the list scrolls.
2. Open Antigravity's page in Settings, expand **Program and updates**, choose
   **Set CLI…**, and enter `/preview/keep-this-draft`. Click **Toggle sample
   connection**. The page stays open and retains that unsaved path.
3. In onboarding, toggle the sample connection. Group counts and Antigravity's
   status change immediately without reopening onboarding or changing focus.
   `Claude · Local` remains Ready despite having no cloud login.
4. With Antigravity needing setup, click **Sign in with Google**. The synthetic
   error appears and the button becomes enabled again. Settings must remain
   closable. Real Google browser, callback and account flows are deliberately
   not exercised by this fixture.
5. Open the Codex and Claude pages and check that each account row keeps its identity and
   that **Sign out** stays in the row's **⋯** menu. Expand the advanced CLI disclosure to reach path,
   reset and update controls. Tab to a row and press Enter/Space; its page must
   open, with a visible focus indicator on the row.
6. Open Kimi's page to find **Install Kimi on this server**, and OpenCode's to find
   **Update OpenCode on this server**. Click each and confirm the fixture error
   appears with its button usable again. Terminal commands remain under
   **Prefer a terminal?**. These clicks never perform a real installation.
7. Open Claude's page and use **Add another Claude account**. Enter an account
   name, cancel, then repeat with **Add another ChatGPT account** on the ChatGPT
   page. Submit once to check that the fixture-only error stays in that window and
   the form remains editable. Neither action should appear on the list, on other
   providers' pages, or on read-only managed ones. Provider-icon
   editing controls should not appear. Repeat at a 390px viewport.
   Repeat with **Add Google account** inside Antigravity. Toggle its sample
   connection and confirm `google@example.test` appears without losing the
   account-name draft. A failed save must leave the draft editable.
7. Open Codex's page, choose **Google Gemini** under **Provider icon**, and reload.
   The selected icon should persist while sibling instances keep their icons.
   Upload a small PNG, JPEG, or WebP and check that it renders in the list and
   picker. Reject unsupported or invalid images with a visible error. **Reset**
   restores the default icon. Check the controls in both themes at desktop and
   narrow widths. The server API test separately verifies on-disk persistence;
   this preview's synthetic state does not survive process restart.
8. Open **ChatGPT plan**. Its page offers **Continue with ChatGPT**,
   not a device code or terminal login. Toggle the sample plan connection:
   the first-use dialog should focus **Got it**, fit at 390px, and explain
   ChatGPT plan usage separately from Tako cloud. Dismiss it, disconnect
   and reconnect the sample: it must not return. The connected page retains
   **Using ChatGPT plan**, **Manage usage**, the synthetic account address,
   and protected sign-out. Check Midnight and Atelier; no horizontal overflow.

Automated coverage:

The offline setup lifecycle additionally drives the real store/card from missing
CLI through refresh failure, installation, sign-in required, and ready on focus,
without reopening the app. It uses synthetic provider responses and verifies the
isolated server reports its own installer platform; it never installs or signs
in to a real provider. Evidence and a 390px screenshot are written under
`.tako-scratch/provider-setup`:

```sh
node --experimental-strip-types scripts/verify-provider-setup.ts
pnpm exec vp test run apps/web/src/state/engine-refresh.test.ts apps/web/src/components/organisms/engines/EngineSetup.refresh.test.ts apps/server/drivers/acp/probe-errors.test.ts
```

```sh
pnpm exec vp test run scripts/verify-engines-ui.test.mjs
pnpm exec vp test run apps/server/antigravity-account-api.test.ts apps/server/drivers/antigravity-account.test.ts apps/web/src/components/organisms/engines/ChatGptPlanSignIn.interaction.test.ts
pnpm exec vp test run apps/web/src/components/organisms/engines/EngineLibrary.test.ts apps/web/src/components/organisms/engines/EnginesSettings.test.ts apps/web/src/components/organisms/engines/EngineSetup.test.ts apps/web/src/components/organisms/engines/ClaudeSignIn.test.ts apps/web/src/components/organisms/engines/ClaudeSignIn.interaction.test.ts apps/web/src/components/organisms/engines/ChatGptPlanSignIn.interaction.test.ts apps/web/src/components/organisms/engines/DeviceSignIn.test.ts apps/web/src/components/organisms/engines/GrokSignIn.interaction.test.ts apps/web/src/components/organisms/engines/EngineSetup.grok.test.ts apps/web/src/components/organisms/settings/SettingsModal.appearance.test.ts apps/web/src/components/organisms/model-picker/ModelPicker.test.ts
pnpm typecheck
pnpm i18n:check
pnpm build
```

Interrupt the foreground launcher to stop only its owned child and remove its
temporary data. Keep the printed server log as evidence. Restore any temporary
browser viewport override after responsive checks. This recipe does not prove
real provider installations or sign-ins; use the separate
[offline server sign-in recipe](server-settings.md) for the real auth boundary.

The Antigravity HTTP fixture creates two independent accounts, rejects invalid
and non-admin requests, switches a bot's model account, and restarts its isolated
server to verify persistence. Identity tests mock Google's token and userinfo
responses and cover caching, credential replacement and lookup failures. Neither
uses a real Google account or proves live Google consent or quota behavior.

Stopping during unfinished Vite dependency transforms can still report exit 13
from `ui.close()`. The app server and its disposable data are cleaned first;
verify those outcomes rather than treating that development-tool exit code as
an installed-app failure. Ready preview shutdown exits 0; startup cancellation
reports the launch-cancelled error.
