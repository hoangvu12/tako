import type { ReactNode } from "react";
import { RadioGroup } from "@/components/atoms/Radio";
import { ChoiceRow } from "@/components/molecules/ControlRows";
import { Card } from "@/components/molecules/RowGroup";
import { haptic } from "../haptics";

export function PickList<V extends string>({ label, picked, choices, footnote, onPick }: {
  label: string;
  picked: V | null;
  choices: readonly { value: V; label: ReactNode; hint?: string }[];
  footnote?: ReactNode;
  onPick: (value: V) => void;
}) {
  return (
    <Card footnote={footnote}>
      <RadioGroup label={label} value={picked} onValueChange={onPick} className="contents">
        {choices.map((choice) => (
          <ChoiceRow key={choice.value} value={choice.value} title={choice.label} hint={choice.hint}
            onClick={() => { haptic("pick"); if (choice.value === picked) onPick(choice.value); }} />
        ))}
      </RadioGroup>
    </Card>
  );
}
