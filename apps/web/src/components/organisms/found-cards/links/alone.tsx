import { useMemo } from "react";
import { LinkList } from "./LinkList";
import { ONE } from "./size";

export const LINK_ALONE_WIDTH = "w-full max-w-none pointer-coarse:max-w-none";

export function LinkAlone({ url, sentAt }: { url: string; sentAt: number }) {
  const links = useMemo(() => [{ id: "0", url }], [url]);
  return <div style={{ height: ONE.height }}><LinkList links={links} sentAt={sentAt} /></div>;
}
