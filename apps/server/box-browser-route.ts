export type BoxBrowserRoute = "mounted" | "host" | "own-box" | "shared-box" | "none";

export function boxBrowserRoute(input: { mountedForTurn: boolean; inTurn: boolean; ownCloudBox: boolean; teamComputer: boolean }): BoxBrowserRoute {
  if (input.mountedForTurn) return "mounted";
  if (!input.ownCloudBox && !input.teamComputer) return "host";
  if (input.teamComputer) return input.inTurn ? "none" : "shared-box";
  return "own-box";
}

export function browserCallComputerResource(input: { mountedResource?: string; ownBoxResource: string; ownCloudBox: boolean; teamComputer: boolean }): string | undefined {
  const route = boxBrowserRoute({ mountedForTurn: Boolean(input.mountedResource), inTurn: true, ownCloudBox: input.ownCloudBox, teamComputer: input.teamComputer });
  return route === "mounted" ? input.mountedResource : route === "own-box" ? input.ownBoxResource : undefined;
}

export function ownBoxBrowser(computer: string | undefined, autoInBox: () => boolean): boolean {
  return computer === "cloud" || (computer === undefined && autoInBox());
}
