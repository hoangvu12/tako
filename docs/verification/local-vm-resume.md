# Local VM stop and resume

Run the focused lifecycle checks in disposable homes:

```sh
pnpm exec vp test run apps/server/container-computer.test.ts apps/server/local-vm-browser-profiles.test.ts apps/server/local-vm-stop-reason.test.ts apps/server/computer-idle.test.ts apps/server/group-local-vm.e2e.test.ts apps/server/routes/desktop-viewer.test.ts apps/web/src/components/LocalComputerSection.test.ts
```

The image preparation fixture runs the generated shell script in a temporary
home and workspace. It supplies synthetic Linux boot and PID 1 start records.
Browser locks are cleared once per container start. A Cua driver restart keeps
live Chromium and Firefox locks. A changed PID 1 start time or boot ID clears
old locks again, including when the container reuses its home directory.

The server fixture runs the actual HTTP routes and idle timer, replacing only
the container boundary and shortening the idle window through a test-only
loader. It verifies idle shutdown stops without deleting, the stop reason
survives a server restart, shared and per-bot starts work, and an Auto turn
resumes an existing desktop even when the per-bot capacity limit is reached.
The reason record matches the runtime's finish timestamp; a later external
stop or an unknown timestamp gets the neutral stopped explanation.

2026-10-01, Docker on Linux: a separately created, disposable container using
the pinned driver-0.20.0-v5 image passed two stop/start cycles. Each cycle
passed the production readiness probe (driver version, health report, and
complete screenshot) and preserved marker files under `/home/cua` and `/opt`.
Two additional abrupt-shutdown cycles used `docker kill --signal KILL` and
confirmed with `docker cp` that `/tmp/.X1-lock` remained in the stopped
container before invoking production Start. Both resumes passed the same
readiness and marker checks. The pinned image's `/usr/local/bin/start-vnc.sh`
removes `/tmp/.X1-lock` and `/tmp/.X11-unix/X1` before launching VNC, addressing
the stale-lock concern behind the earlier blanket refusal to resume.
The fixtures used empty temporary workspaces and were removed afterward.
No image rebuild was required. That live acceptance does not cover Podman,
Apple container, native iOS, or persistence across image replacement.

