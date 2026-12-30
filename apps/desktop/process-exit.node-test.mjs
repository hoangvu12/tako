import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createStderrTail } from "./process-exit.mjs";

const thrown = (source) => {
  const run = spawnSync(process.execPath, ["-e", source], { encoding: "utf8" });
  assert.equal(run.status, 1);
  const tail = createStderrTail();
  tail.push(run.stderr);
  return tail.problem();
};

test("a server that throws while starting is named by the error Node printed, not left as a bare exit 1 (#521)", () => {
  assert.equal(thrown("class DataDirLeaseError extends Error { name = 'DataDirLeaseError' }; function leaseError(m) { return new DataDirLeaseError(m) }; throw leaseError('The Tako desktop lease delegation is invalid; refusing to start to protect its state.')"),
    "DataDirLeaseError: The Tako desktop lease delegation is invalid; refusing to start to protect its state.");
  assert.equal(thrown("const store = {}; store.bots.map(String)"), "TypeError: Cannot read properties of undefined (reading [text])");
  assert.equal(thrown("Promise.reject(new RangeError('Invalid time value'))"), "RangeError: Invalid time value");
  const listen = createStderrTail();
  listen.push("Tako cannot listen on 127.0.0.1:18799: the port is already in use, often by another Tako server on the same host. Stop that program, or set TAKO_PORT to another port.\n");
  assert.match(listen.problem() ?? "", /^Tako cannot listen on \[ip\]:18799: the port is already in use/);
  const denied = createStderrTail();
  denied.push("Tako's server failed to listen on 127.0.0.1:8799: listen EACCES: permission denied 127.0.0.1:8799\n");
  assert.equal(denied.problem(), "Tako's server failed to listen on [ip]:8799: listen EACCES: permission denied [ip]:8799");
});

test("a SQLite error at start is named by its message and SQLite's wording, not by its errstr line scrubbed to [text] (#521)", () => {
  assert.equal(thrown("new (require('node:sqlite').DatabaseSync)(':memory:').exec('CREATE VIRTUAL TABLE t USING nosuchmod(x)')"),
    "Error: no such module: nosuchmod (SQLite: SQL logic error, errcode 1)");
  assert.equal(thrown("Promise.reject(Object.assign(new Error('disk I/O error'), { code: 'ERR_SQLITE_ERROR', errcode: 522, errstr: 'disk I/O error' }))"),
    "Error: disk I/O error (SQLite: disk I/O error, errcode 522)");
  // properties under a header never name the failure themselves, whatever their words
  const other = createStderrTail();
  other.push("Error: boom\n    at x (y.js:1:1) {\n  reason: 'an error deep inside'\n}\n");
  assert.equal(other.problem(), "Error: boom");
});
