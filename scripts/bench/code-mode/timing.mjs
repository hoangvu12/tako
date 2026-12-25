import { appendFileSync } from 'node:fs';
import { ChildProcess } from 'node:child_process';
import { Server } from 'node:http';
const note = name => appendFileSync('/mnt/timing', `${JSON.stringify({ name, at: Date.now() })}\n`);
const spawn = ChildProcess.prototype.spawn;
ChildProcess.prototype.spawn = function(options) {
  const result = spawn.call(this, options);
  if (options.file.endsWith('/claude') && options.args.includes('stream-json')) note('spawn');
  return result;
};
const emit = Server.prototype.emit;
Server.prototype.emit = function(event, ...args) {
  if (event === 'request' && args[0].url.startsWith('/api/internal/mcp-http/')) note('mcp');
  return emit.call(this, event, ...args);
};
