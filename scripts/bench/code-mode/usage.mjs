import { createUnzip, createBrotliDecompress, createZstdDecompress } from 'node:zlib';
import { StringDecoder } from 'node:string_decoder';

export const perMillion = { input_tokens: 4, cache_read_input_tokens: 0.2, cache_creation_input_tokens: 5, output_tokens: 20 };

export function price(request) {
  if (request.invalid || !request.stop_reason || request.input_tokens == null || request.output_tokens == null) return NaN;
  return Object.entries(perMillion).reduce((n, [k, rate]) => n + (request[k] ?? 0) * rate / 1e6, 0);
}

export function recordUsage(response, request) {
  request.toolUses = [];
  request.encoding = response.headers['content-encoding'] ?? 'identity';
  response.once('data', () => { request.ttfb = Date.now() - request.at; });
  const decompress = { gzip: createUnzip, deflate: createUnzip, br: createBrotliDecompress, zstd: createZstdDecompress }[request.encoding];
  const stream = decompress ? response.pipe(decompress()) : response;
  stream.on('error', () => { request.invalid = true; });
  const decoder = new StringDecoder('utf8');
  let pending = '';
  function parse(line) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let event;
    try { event = JSON.parse(data); } catch { request.invalid = true; return; }
    const usage = event.message?.usage ?? event.usage;
    for (const key in perMillion) if (Number.isFinite(usage?.[key])) request[key] = usage[key];
    if (event.delta?.stop_reason) request.stop_reason = event.delta.stop_reason;
    if (event.content_block?.type === 'tool_use') request.toolUses.push(event.content_block.name);
    if (event.type === 'error') request.invalid = true;
  }
  stream.on('data', chunk => {
    const lines = (pending + decoder.write(chunk)).split('\n');
    pending = lines.pop();
    for (const line of lines) parse(line);
  });
  stream.on('end', () => {
    parse(pending + decoder.end());
    request.duration = Date.now() - request.at;
    if (request.invalid || !request.stop_reason || request.input_tokens == null || request.output_tokens == null) return;
    for (const key in perMillion) request[key] ??= 0;
    request.usd = price(request);
  });
}
