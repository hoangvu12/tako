import { LoadFailed } from "@/components/molecules/LoadFailed";
import { Card } from "@/components/molecules/RowGroup";

export function VoiceNotRead({ block, onTryAgain }: { block: string; onTryAgain(): Promise<unknown> }) {
  return (
    <Card data-settings-block={block}>
      <LoadFailed askAgain={onTryAgain} />
    </Card>
  );
}
