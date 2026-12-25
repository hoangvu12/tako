/** Ids as the API keys page has them. */
export interface ApiKeysStatus {
  homeOffline: boolean;
  /** Keys only Home can give out, while it can't be reached. */
  onHome: string[];
  onlyHere: string[];
}
