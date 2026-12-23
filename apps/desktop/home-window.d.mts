/** What this computer's screen says while its server is stopped for a move to the server `name`. */
export type HomeView = { screen: "opening" } | { screen: "moving"; name: string };
/** This computer's screen (preload `home`). */
export interface HomeBridge {
  state(): Promise<HomeView>;
  onState(callback: (view: HomeView) => void): () => void;
  /** Look again now. */
  retry(): Promise<HomeView>;
}
export declare const HOME_SCREEN_PATH: string;
