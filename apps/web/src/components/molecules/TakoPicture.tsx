import type { TakoBodyId, TakoLookId } from "../../../../../packages/shared/tako-looks";
import { TakoAvatar, type TakoAvatarProps } from "@/components/atoms/Avatar";

export type TakoPictureProps = { look: TakoLookId; body?: TakoBodyId; state?: TakoAvatarProps["state"]; size?: number };

export function TakoPicture({ size = 72, ...tako }: TakoPictureProps) {
  return <TakoAvatar {...tako} color="lavender" size={size} animated={false} />;
}
