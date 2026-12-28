import type * as drawing from "@/components/organisms/designs/renderer";

export const openRenderer: typeof drawing.openRenderer = () => Promise.reject(new Error("This app shows Designs as pictures."));
