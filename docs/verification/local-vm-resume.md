# Local VM stop and resume

Run the focused lifecycle checks in disposable homes:

```sh
pnpm exec vp test run apps/server/container-computer.test.ts apps/server/local-vm-stop-reason.test.ts apps/server/computer-idle.test.ts apps/server/runtime-roots.e2e.test.ts apps/server/routes/desktop-viewer.test.ts
```

The server fixture runs the actual HTTP routes and idle timer, replacing only
the container boundary and shortening the idle window through a test-only
loader. It verifies idle shutdown stops without deleting, the stop reason
survives a server restart, shared and per-bot starts work, and an Auto turn
resumes an existing desktop even when the per-bot capacity limit is reached.
The reason record matches the runtime's finish timestamp; a later external
stop or an unknown timestamp gets the neutral stopped explanation.

