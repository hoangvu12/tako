import { createContext, useContext } from "react";

export interface SubPage { id: string; title: string }
export interface SubPageNav { at: string | undefined; open: (id: string, title: string, inPlaceOfThisPage?: boolean) => void; back: () => void; stack?: readonly SubPage[]; to?: (stack: readonly SubPage[]) => void }

export const SubPageContext = createContext<SubPageNav>({ at: undefined, open: () => {}, back: () => {} });

export function useSubPage(): SubPageNav {
  return useContext(SubPageContext);
}
