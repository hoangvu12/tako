# Team package export and import

The package format and import/export helpers remain available. The former
whole-team share dialog and its HTTP/browser round-trip fixtures were removed
with the Advanced UI, so they are not current acceptance checks.
See [the package guide](../team-sharing.md) for the format.

## Format, export and import units

```sh
pnpm exec vp test run packages/shared/package-format.test.ts apps/server/package-export.test.ts apps/server/package-import.test.ts apps/server/bot-package.test.ts
```

- `packages/shared/package-format.test.ts` parses every file in
  `packages/shared/package-fixtures/` to the sha256, keys, summary, secret findings and
  v1 downgrade recorded in `manifest.json` (Admin reads the same files), and
  covers the 4 MiB boundary, stripped authority fields, the publisher rule,
  each refusal sentence, redaction and the canonical form.
- `apps/server/package-export.test.ts` covers team scoping, starter-note caps,
  redaction, picture and connection skips, key stability across renames,
  what "all" leaves out (100 per bot with switched-on skills first, 128 per
  team, conflicting names), exact choices refused with `TeamExportError`,
  the dialog's starting ticks always being a choice that fits (and still
  fitting with any one box unticked), and connection addresses: one table of
  keys that must not travel (sign-in part, fragment, query and matrix values,
  a key in a subdomain, short hex keys, 24 letters or digits in a row, a key
  after `: @ ! $ ' ( ) * ,` inside a segment, a key as a query or matrix
  name, a percent-escaped key) and one of plain addresses that must stay
  byte for byte (`github-mcp-server-2024`, `acme-corp-2025-sales`,
  `path%20with%20spaces`, localhost).
- `apps/server/package-import.test.ts` imports into a real store, routine manager,
  skill store and memory in a throwaway home: every part, repeat imports,
  MCP policy refusal, full rollback when the last step fails, the library
  refusal, run-limit adjustment, and the organization path (skills on,
  provenance stamps, "already added", refused mismatches).

## Renderer state helpers

```sh
pnpm exec vp test run apps/web/src/lib/team-share.test.ts apps/web/src/lib/team-import.test.ts
```

These pure-function tests cover export-body construction, skill choices and
counts, pictures, starter notes, refused previews and import state. They do not
render a share dialog, save a native file, or prove an HTTP round trip. A new
isolated integration fixture is required before claiming those flows work.

## Template sidebar UI

```sh
DUSK_UI_E2E=1 pnpm exec vp test run scripts/testing/team-template-ui.e2e.test.ts --silent=false
```

This owns a disposable `control-dusk ui` app. It sends a fixture conversation,
creates two existing sections, imports a catalog template, then imports the
same template through the file input. It checks the preview copy, distinct
new sections, and preservation of existing bots and their conversation.
The catalog download is simulated; the renderer, import API and persistence
are real. The file-input change handler is exercised, not the OS file picker.
The output includes the fixture log path and a sidebar screenshot saved at
`.dusk-scratch/verify-evidence/template-import-sections.png`.

## Explicit skills in setup packages

The existing package export API accepts an explicit list of imported skill names:
`POST /api/teams/export` with
`{"format":"package","skillIds":["source-check"]}`. It exports those names from
visible bots only. Omitting `skillIds` or using `[]` includes no skills.
The full workspace backup in Settings includes the complete workspace skill
files and state.

Packages carry only `SKILL.md`, never supporting files, enabled state or local
attachment paths. At most 20 skill definitions are accepted, with the existing
256 KiB per-file limit; Markdown exports must also fit the 1 MB import limit.
Names and frontmatter must agree, references must resolve, and conflicting
copies of a named skill are rejected. Teams → Import lists the included names;
imported skills stay disabled until individually reviewed and enabled in the
bot profile. Existing scheduled routines still arrive paused.

```sh
pnpm exec vp test run apps/server/team-package-skills.e2e.test.ts --silent=false
```

This launches and cleans its own fake-engine fixture. It verifies explicit-only
export, disabled imports, unchanged original bots and rollback after an induced
skill-storage failure. It also checks a real copied bot turn does not receive
disabled instructions. Its JSON output includes the fixture details and
persistent log path. The test does not prove the import preview's appearance;
check that separately in a fixture renderer.

## Team backups from older versions

`POST /api/teams/import` still takes a `dusk.backup` file, which the demo seed
and several server tests use to start with a filled chat. No page or Action
offers it, and nothing writes such a file any more: full backups are under
**Settings → Backups** ([workspace-backups.md](workspace-backups.md)).
`apps/server/team-backup.test.ts` covers the import.
