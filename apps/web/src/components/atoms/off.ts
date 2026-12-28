import { createContext, useContext, useEffect, useState } from "react";

export const Off = createContext<boolean | null>(null);
export const useOff = () => useContext(Off) === true;

export function useCloseWhenOff(open: boolean, close: (refocus: boolean) => void): void {
  const off = useOff();
  useEffect(() => { if (off && open) close(false); }, [off, open, close]);
}

export function useOpenWhileOn() {
  const off = useOff();
  const [open, setOpen] = useState(false);
  if (off && open) setOpen(false);
  return [open, setOpen] as const;
}
