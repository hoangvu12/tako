import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { IconButton } from "@/components/atoms/IconButton";

export interface Weekday {
  value: string;
  letter: string;
  name: string;
}

export function WeekdayPicker({ days, picked, onPick, disabled, firstDay, ...group }: {
  days: readonly Weekday[];
  picked: readonly string[];
  onPick: (picked: string[]) => void;
  disabled?: boolean;
  firstDay?: { [hook: `data-${string}`]: string };
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}) {
  return (
    <ToggleGroup {...group} multiple loop={false} value={[...picked]} onValueChange={(next) => onPick(next)} disabled={disabled} className="flex flex-wrap gap-1.5 rounded-full">
      {days.map(({ value, letter, name }, at) => (
        <Toggle key={value} value={value} {...(at === 0 && firstDay)}
          render={({ children, ...button }, { pressed }) => <IconButton {...button} size="day" label={name} look={pressed ? "primary" : "filled"} pressed={pressed === true}>{children}</IconButton>}>
          <span className="text-small font-medium">{letter}</span>
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
