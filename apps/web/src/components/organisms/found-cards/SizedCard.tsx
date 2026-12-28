import { useLayoutEffect, useRef, useState } from "react";
import type { CardKind } from "../../../../../../packages/shared/cards/card";
import type { LazyScreen } from "@/components/organisms/app-frame/lazy-screen";
import type { CardLayout, CardProps, CardSize, ChatCardProps } from "./view";

export function SizedCard<Kind extends CardKind, Layout extends CardLayout>({ props, size, Card }: { props: ChatCardProps<Kind>; size: CardSize<Kind, Layout>; Card: LazyScreen<CardProps<Kind, Layout>> }) {
  const { card } = props;
  const row = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ room: number; layout: Layout }>();
  const [unfolded, setUnfolded] = useState(false);
  useLayoutEffect(() => {
    const element = row.current!;
    const place = () => {
      const room = element.clientWidth;
      setPlaced((was) => was?.room === room ? was : { room, layout: size(card, room) });
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(element);
    return () => resized.disconnect();
  }, [card, size]);
  return (
    <div ref={row} className="w-full min-w-0">
      {placed && (
        <div style={{ width: placed.layout.width, [unfolded ? "minHeight" : "height"]: placed.layout.height }}>
          <Card {...props} layout={placed.layout} unfolded={unfolded} unfold={() => setUnfolded(true)} />
        </div>
      )}
    </div>
  );
}
