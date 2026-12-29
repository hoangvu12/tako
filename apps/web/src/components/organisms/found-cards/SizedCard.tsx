import { useLayoutEffect, useRef, useState } from "react";
import type { CardKind } from "../../../../../../packages/shared/cards/card";
import type { LazyScreen } from "@/components/organisms/app-frame/lazy-screen";
import type { CardLayout, CardProps, CardSize, ChatCardProps } from "./view";

export function SizedCard<Kind extends CardKind, Layout extends CardLayout>({ props, size, Card }: { props: ChatCardProps<Kind>; size: CardSize<Kind, Layout>; Card: LazyScreen<CardProps<Kind, Layout>> }) {
  const { card } = props;
  const row = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>();
  const [unfolded, setUnfolded] = useState(false);
  if (props.showsAll && !unfolded) setUnfolded(true);
  useLayoutEffect(() => {
    const element = row.current!;
    let room: number | undefined;
    const place = () => {
      if (element.clientWidth === room) return;
      room = element.clientWidth;
      setLayout(size(card, room));
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(element);
    return () => resized.disconnect();
  }, [card, size]);
  return (
    <div ref={row} className="w-full min-w-0">
      {layout && (
        <div style={{ width: layout.width, [unfolded ? "minHeight" : "height"]: layout.height }}>
          <Card {...props} layout={layout} unfolded={unfolded} unfold={() => setUnfolded(true)} />
        </div>
      )}
    </div>
  );
}
