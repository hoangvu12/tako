import { useState } from "react";

export function useOptimisticSwitch(saved: boolean, isBusy: boolean, onChange: (checked: boolean) => void | Promise<unknown>) {
  const [pressed, setPressed] = useState<boolean | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);
  const isSaving = isBusy || isAnswering;
  if (pressed !== null && !isSaving) setPressed(null);

  return {
    checked: pressed ?? saved,
    isSaving,
    change: (value: boolean) => {
      setPressed(value);
      const answer = onChange(value);
      if (!(answer instanceof Promise)) return;
      setIsAnswering(true);
      void answer.finally(() => setIsAnswering(false));
    },
  };
}
