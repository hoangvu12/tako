export const fourVoices = (env: NodeJS.ProcessEnv = process.env): boolean => env.TAKO_FOUR_VOICES === "1";
