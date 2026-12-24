// agent-desktop's tool server as 1.4.1 answers it, on a screen with one window. Its arguments before `mcp` name the
// computer: they are that window's title. Calls are appended to DUSK_TEST_DESKTOP_LOG when set.
import { appendFileSync } from 'node:fs';

const flags = process.argv.slice(process.argv.indexOf('mcp') + 1);
const computer = process.argv.slice(2, process.argv.indexOf('mcp'));
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=';
const window = { id: 'w-1', app: 'fixture', title: computer.join(' '), pid: 1, is_focused: true, bounds: { x: 0, y: 0, width: 1280, height: 800 } };
const button = { ref_id: '@s1:e1', role: 'button', name: 'Fixture button' };
const DATA = {
  desktop_session_start: () => ({ session_id: 'fixture-session' }),
  desktop_list_windows: () => [window],
  desktop_snapshot: () => ({ snapshot_id: 's1', window, tree: { role: 'window', name: window.title, children: [button] } }),
  desktop_find: ({ name }) => ({ match: { ...button, name } }),
  desktop_get: ({ property }) => ({ property, value: property === 'bounds' ? { x: 100, y: 200, width: 40, height: 20 } : null }),
  desktop_screenshot: () => ({ format: 'png', width: 1, height: 1, scale_factor: 1 }),
};
const cancelled = new Set();
const write = (frame) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`);

async function call({ name, arguments: args }) {
  if (process.env.DUSK_TEST_DESKTOP_LOG) appendFileSync(process.env.DUSK_TEST_DESKTOP_LOG, `${JSON.stringify({ computer, flags, name, args })}\n`);
  if (name === 'desktop_wait' && args.ms) await new Promise((resolve) => setTimeout(resolve, args.ms));
  const command = name.slice('desktop_'.length).replaceAll('_', '-');
  const text = JSON.stringify({ version: '2.7', ok: true, command, data: DATA[name]?.(args) ?? {} });
  return { content: [...(name === 'desktop_screenshot' ? [{ type: 'image', data: PIXEL, mimeType: 'image/png' }] : []), { type: 'text', text }], isError: false };
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('end', () => process.exit(0));
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf('\n'); at !== -1; at = buffer.indexOf('\n')) {
    const { id, method, params } = JSON.parse(buffer.slice(0, at));
    buffer = buffer.slice(at + 1);
    if (method === 'notifications/cancelled') cancelled.add(params.requestId);
    if (id === undefined) continue;
    if (method === 'initialize') write({ id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'agent-desktop', version: '1.4.1' } } });
    else if (method === 'tools/call') void call(params).then((result) => { if (!cancelled.has(id)) write({ id, result }); });
    else write({ id, error: { code: -32601, message: 'Method not found' } });
  }
});
