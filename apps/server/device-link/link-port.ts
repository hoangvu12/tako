const DEFAULT_LINK_PORT = 8797;

export function linkPort(): number {
  const port = Number(process.env.DUSK_LINK_PORT);
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : DEFAULT_LINK_PORT;
}
