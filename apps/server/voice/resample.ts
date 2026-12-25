export function createResampler(from: number, to: number): (pcm: Uint8Array) => Buffer {
  if (from === to) return (pcm) => Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const step = from / to;
  let lastSample = 0;
  let readAt = 0;
  return (pcm) => {
    const input = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const count = Math.floor(input.length / 2);
    const sample = (index: number): number => index < 0 ? lastSample : input.readInt16LE(index * 2);
    const out: number[] = [];
    for (; readAt <= count - 1; readAt += step) {
      const left = Math.floor(readAt), share = readAt - left;
      out.push(share ? sample(left) * (1 - share) + sample(left + 1) * share : sample(left));
    }
    if (count) lastSample = sample(count - 1);
    readAt -= count;
    const output = Buffer.alloc(out.length * 2);
    out.forEach((value, index) => output.writeInt16LE(Math.round(value), index * 2));
    return output;
  };
}
