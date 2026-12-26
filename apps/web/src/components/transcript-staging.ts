import { createContext } from "react";

export interface TranscriptStaging {
  afterSlide?: (step: () => void) => () => void;
}

export const TranscriptStaging = createContext<TranscriptStaging>({});
