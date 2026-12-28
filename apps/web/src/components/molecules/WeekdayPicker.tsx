import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { IconButton } from "@/components/atoms/IconButton";
import { cn } from "@/lib/cn";

export interface Weekday {
  value: string;
  letter: string;
  name: string;
}

export function WeekdayPicker({ days, picked, onPick, wrong, disabled, firstDay, ...group }: {
  days: readonly Weekday[];
  picked: readonly string[];
  onPick: (picked: string[]) => void;
  wrong?: boolean;
  disabled?: boolean;
  firstDay?: { [hook: `data-${string}`]: string };
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}) {
  return (
    <ToggleGroup {...group} multiple loop={false} value={[...picked]} onValueChange={(next) => onPick(next)} disabled={disabled} aria-invalid={wrong || undefined}
      className={cn("flex flex-wrap gap-1.5 rounded-full", wrong && "-m-1 bg-danger-wash p-1")}>
      {days.map(({ value, letter, name }, at) => (
        <Toggle key={value} value={value} {...(at === 0 && firstDay)}
          render={({ children, ...button }, { pressed }) => <IconButton {...button} size="day" label={name} look={pressed ? "primary" : "filled"} pressed={pressed === true}>{children}</IconButton>}>
          <span className="text-small font-medium">{letter}</span>
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
