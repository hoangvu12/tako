type Api = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>;

export async function asTeamBot<T extends { id: string; threadId: string }>(api: Api, source: { id: string }): Promise<T> {
  const seated = await api("POST", "/api/groups", { name: "Seat", memberIds: [source.id], setup: { bulletin: "" } });
  if (seated.status !== 201) throw new Error(`could not seat ${source.id}: ${JSON.stringify(seated.body)}`);
  const room = seated.body.group as { id: string; memberIds: string[] };
  await api("DELETE", `/api/groups/${room.id}`);
  await api("DELETE", `/api/bots/${source.id}`);
  return ((await api("GET", "/api/bots?messages=0")).body.bots as T[]).find((bot) => bot.id === room.memberIds[0])!;
}
