const seen = new Set<() => string | Promise<string>>();
let refuseStory = Promise.withResolvers<never>();

export function onRedTell(whatWasSeen: () => string | Promise<string>): void {
  seen.add(whatWasSeen);
}

export const whatWasSeen = async (): Promise<string> => (await Promise.all([...seen].map((tell) => tell()))).join("\n\n");

export function complain(about: Error): void {
  refuseStory.reject(about);
}

export async function unlessSomebodyComplains(story: () => Promise<void>): Promise<void> {
  refuseStory = Promise.withResolvers();
  await Promise.race([story(), refuseStory.promise]);
}
