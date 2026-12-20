export const TAKO_VIEWBOX = "-42 -82 84 84";
export const TAKO_LINE = "#2a1116";
export const TAKO_BODY = "M 30 -8 q -7.5 9 -15 0 q -7.5 9 -15 0 q -7.5 9 -15 0 q -7.5 9 -15 0 C -32.5 -29.2 -28.5 -53 -18 -59 Q 0 -55.5 18 -59 C 28.5 -53 32.5 -29.2 30 -8 Z";
const SHAPES = `<path d="${TAKO_BODY}"/><circle cx="-21.5" cy="-56" r="8.6"/><circle cx="21.5" cy="-56" r="8.6"/>`;
const FACE = `<path d="M -18.6 -35.4 L -9.6 -37.6 M 18.6 -35.4 L 9.6 -37.6" stroke-width="4.2"/><path d="M -5 -36.2 Q -2.5 -31.7 0 -36.2 Q 2.5 -31.7 5 -36.2" stroke-width="3.6"/>`;
const CHEEKS = [-24.5, -19, 19, 24.5].map((x) => `<ellipse cx="${x}" cy="-30" rx="2.2" ry="3.4" transform="rotate(${x < 0 ? -10 : 10} ${x} -30)"/>`).join("");

export function takoStillSvg({ ink, size }) {
  return `<svg width="${size}" height="${size}" viewBox="${TAKO_VIEWBOX}" overflow="visible" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">`
    + `<g fill="${TAKO_LINE}" stroke="${TAKO_LINE}" stroke-width="6.4" stroke-linejoin="round">${SHAPES}</g><g fill="${ink}">${SHAPES}</g>`
    + `<g fill="none" stroke="${TAKO_LINE}" stroke-linecap="round" stroke-linejoin="round">${FACE}</g><g fill="#f6a9bd">${CHEEKS}</g></svg>`;
}

export function paintTako(g, body, ink, line, pose) {
  const shapes = (paint) => {
    paint(new Path2D(body));
    for (const side of [-1, 1]) {
      g.beginPath();
      g.arc(side * 21.5, -56, 8.6, 0, Math.PI * 2);
      paint();
    }
  };
  if (pose) {
    g.lineJoin = "round";
    g.lineWidth = 6.4;
    g.strokeStyle = "#2a1116";
    shapes((path) => (path ? g.stroke(path) : g.stroke()));
  }
  g.fillStyle = ink;
  shapes((path) => (path ? g.fill(path) : g.fill()));
  if (!pose) return;
  g.fillStyle = "#f6a9bd";
  for (const x of [-24.5, -19, 19, 24.5]) {
    g.beginPath();
    g.ellipse(x, -30, 2.2, 3.4, (Math.sign(x) * 10 * Math.PI) / 180, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = line;
  g.fillStyle = line;
  g.lineCap = "round";
  const eyeY = -36.5;
  for (const side of [-1, 1]) {
    g.beginPath();
    if (pose === "working" || pose === "thinking") {
      g.ellipse(side * 14.1, eyeY - (pose === "thinking" ? 2.5 : 0), 3.5, 4.7, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      g.lineWidth = 4.2;
      g.moveTo(side * 18.6, eyeY + 1.1);
      g.lineTo(side * 9.6, eyeY - 1.1);
      g.stroke();
    }
  }
  g.beginPath();
  g.lineWidth = 3.6;
  if (pose === "happy") {
    g.moveTo(-7, eyeY + 0.6);
    g.lineTo(7, eyeY + 0.6);
    g.quadraticCurveTo(7, eyeY + 8.6, 0, eyeY + 8.6);
    g.quadraticCurveTo(-7, eyeY + 8.6, -7, eyeY + 0.6);
    g.closePath();
    g.fillStyle = "#7c2b3f";
    g.fill();
    g.lineWidth = 2.8;
  } else {
    g.moveTo(-5, eyeY + 0.3);
    g.quadraticCurveTo(-2.5, eyeY + 4.8, 0, eyeY + 0.3);
    g.quadraticCurveTo(2.5, eyeY + 4.8, 5, eyeY + 0.3);
  }
  g.stroke();
}
