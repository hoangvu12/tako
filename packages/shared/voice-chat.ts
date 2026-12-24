export const VOICE_SPEEDS = ["0.5", "0.75", "1", "1.25", "1.5", "2"] as const;
export const CALL_BAR_SPEEDS = { slower: "0.9", faster: "1.15" } as const;
export const KNOWN_VOICE_SPEEDS = [...VOICE_SPEEDS, CALL_BAR_SPEEDS.slower, CALL_BAR_SPEEDS.faster] as const;

export const VOICE_LANGUAGES = [
  ["auto", "Auto-detect"], ["en", "English"], ["ar-EG", "Arabic (Egypt)"], ["ar-SA", "Arabic (Saudi Arabia)"], ["ar-AE", "Arabic (United Arab Emirates)"],
  ["bn", "Bengali"], ["ca", "Catalan"], ["zh-CN", "Chinese (Simplified)"], ["da", "Danish"], ["nl", "Dutch"], ["fi", "Finnish"], ["fr", "French"],
  ["de", "German"], ["hi", "Hindi"], ["hu", "Hungarian"], ["id", "Indonesian"], ["it", "Italian"], ["ja", "Japanese"], ["ko", "Korean"], ["pl", "Polish"],
  ["pt-BR", "Portuguese (Brazil)"], ["pt-PT", "Portuguese (Portugal)"], ["ru", "Russian"], ["es-MX", "Spanish (Mexico)"], ["es-ES", "Spanish (Spain)"],
  ["sv", "Swedish"], ["th", "Thai"], ["tr", "Turkish"], ["vi", "Vietnamese"],
] as const;
export const VOICE_LANGUAGE_CODES = VOICE_LANGUAGES.map(([code]) => code);
