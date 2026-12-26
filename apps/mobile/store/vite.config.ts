import base from "../vite.config.ts";

// TAKO_VITE_CACHE_DIR keeps a worktree's prebundle out of the checkout's shared one
export default {
  ...base,
  ...(process.env.TAKO_VITE_CACHE_DIR ? { cacheDir: process.env.TAKO_VITE_CACHE_DIR } : {}),
};
