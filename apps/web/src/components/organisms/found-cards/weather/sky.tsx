import type { ReactNode } from "react";
import type { Sky } from "../../../../../../../packages/shared/cards/weather";

const SUN = "#f6b73c";
const MOON = "#a5abe8";
const DROP = "#5aa7ff";
const CLOUD = "color-mix(in srgb, var(--color-ink) 45%, var(--color-card))";
const FLAKE = "color-mix(in srgb, var(--color-ink) 80%, var(--color-card))";

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

function Sun({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g stroke={SUN} strokeWidth={1.6} strokeLinecap="round">
      <circle cx={x} cy={y} r={r} fill={SUN} stroke="none" />
      {RAYS.map((turn) => <path key={turn} d={`M${x} ${y - r - 1.8}v-1.6`} transform={`rotate(${turn} ${x} ${y})`} />)}
    </g>
  );
}

const Moon = ({ scale = 1, x = 0, y = 0 }: { scale?: number; x?: number; y?: number }) =>
  <path fill={MOON} transform={`translate(${x} ${y}) scale(${scale})`} d="M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8a8.6 8.6 0 1 0 10.8 10.8z" />;

const Cloud = ({ y = 0 }: { y?: number }) =>
  <path fill={CLOUD} transform={`translate(0 ${y})`} d="M7 18.5a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 10a4.25 4.25 0 0 1 .5 8.5z" />;

const falling = (xs: number[], length: number): ReactNode =>
  <g stroke={DROP} strokeWidth={1.6} strokeLinecap="round">{xs.map((x) => <path key={x} d={`M${x} 18.2l${-length * 0.4} ${length}`} />)}</g>;

const flakes = (xs: number[]): ReactNode => xs.map((x, index) => <circle key={x} cx={x} cy={index % 2 ? 21.4 : 19.4} r={1.1} fill={FLAKE} />);

const LIGHT = (night: boolean): ReactNode => night ? <Moon scale={0.62} x={8.4} y={-0.6} /> : <Sun x={16.4} y={7.2} r={3.1} />;

const ART: Record<Sky, (night: boolean) => ReactNode> = {
  clear: (night) => night ? <Moon /> : <Sun x={12} y={12} r={4.6} />,
  fair: (night) => <>{LIGHT(night)}<g transform="translate(1.5 7.4) scale(0.62)"><Cloud /></g></>,
  partlyCloudy: (night) => <>{LIGHT(night)}<g transform="translate(-0.6 2.6) scale(0.86)"><Cloud /></g></>,
  cloudy: () => <Cloud y={-2} />,
  fog: () => <><Cloud y={-5} /><path stroke={CLOUD} strokeWidth={1.6} strokeLinecap="round" d="M5 17.2h14M7.5 20.6h9" /></>,
  lightRain: () => <><Cloud y={-4.4} />{falling([10, 15], 2.6)}</>,
  rain: () => <><Cloud y={-4.4} />{falling([8.4, 12.4, 16.4], 3.4)}</>,
  heavyRain: () => <><Cloud y={-4.4} />{falling([7, 10.4, 13.8, 17.2], 4.2)}</>,
  sleet: () => <><Cloud y={-4.4} />{falling([9, 16.4], 3.2)}{flakes([12.4])}</>,
  snow: () => <><Cloud y={-4.4} />{flakes([8, 11, 14, 17])}</>,
  thunder: () => <><Cloud y={-4.4} /><path fill={SUN} d="M12.8 14.6l-3.4 4.6h2.5l-1 3.6 3.9-5h-2.6z" /></>,
};

export function SkyPicture({ sky, night = false, size }: { sky: Sky; night?: boolean; size: number }) {
  return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">{ART[sky](night)}</svg>;
}

export function SunPicture({ rise, size }: { rise: boolean; size: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path fill={SUN} d="M6.6 18a5.4 5.4 0 0 1 10.8 0z" />
      <g stroke={SUN} strokeWidth={1.6} strokeLinecap="round">
        <path d="M3 18h18M5.5 21.2h13" />
        <path d={rise ? "M12 9.4V3.6M9.6 6l2.4-2.4L14.4 6" : "M12 3.6v5.8M9.6 7l2.4 2.4L14.4 7"} strokeLinejoin="round" />
      </g>
    </svg>
  );
}
