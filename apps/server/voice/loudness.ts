const LOUD = 0.01;

export function isLoud(pcm: Uint8Array): boolean {
  const sound = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), samples = Math.floor(pcm.byteLength / 2);
  let sum = 0;
  for (let at = 0; at < samples; at += 1) sum += (sound.getInt16(at * 2, true) / 32_768) ** 2;
  return samples > 0 && Math.sqrt(sum / samples) > LOUD;
}
