export declare const TAKO_VIEWBOX: string;
export declare const TAKO_LINE: string;
export declare const TAKO_BODY: string;
export declare function takoStillSvg(options: { ink: string; size: number }): string;
export declare function paintTako(g: CanvasRenderingContext2D, body: string, ink: string, line: string, pose: "idle" | "working" | "happy" | "thinking" | null): void;
