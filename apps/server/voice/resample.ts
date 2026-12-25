/** Changes the rate of 16-bit mono sound that arrives in pieces, straight between neighbouring samples. */
export function createResampler(from: number, to: number): (pcm: Uint8Array) => Buffer {
  if (from === to) return (pcm) => Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const step = from / to;
  let before = 0;
  /** Where the next sample is read, counted from the piece's first; -1 is the last piece's last. */
  let at = 0;
  return (pcm) => {
    const input = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const count = Math.floor(input.length / 2);
    const sample = (index: number): number => index < 0 ? before : input.readInt16LE(index * 2);
    const out: number[] = [];
    for (; at <= count - 1; at += step) {
      const left = Math.floor(at), share = at - left;
      out.push(share ? sample(left) * (1 - share) + sample(left + 1) * share : sample(left));
    }
    if (count) before = sample(count - 1);
    at -= count;
    const output = Buffer.alloc(out.length * 2);
    out.forEach((value, index) => output.writeInt16LE(Math.round(value), index * 2));
    return output;
  };
}
