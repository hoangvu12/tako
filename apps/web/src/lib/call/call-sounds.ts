import ended from "@/assets/sounds/call-ended.mp3";
import mute from "@/assets/sounds/call-mute.mp3";
import ringing from "@/assets/sounds/call-ringing.mp3";
import unmute from "@/assets/sounds/call-unmute.mp3";

let ring: HTMLAudioElement | undefined;
let moment: HTMLAudioElement | undefined;

function play(sound: string, loop: boolean): HTMLAudioElement {
  const audio = new Audio(sound);
  audio.loop = loop;
  void audio.play().catch(() => {});
  return audio;
}

function playMoment(sound: string): void {
  moment?.pause();
  moment = play(sound, false);
}

export function startRinging(): void {
  moment?.pause();
  ring?.pause();
  ring = play(ringing, true);
}

export function stopRinging(): void {
  ring?.pause();
  ring = undefined;
}

export const playMuted = (muted: boolean): void => playMoment(muted ? mute : unmute);
export const playEnded = (): void => playMoment(ended);
