const PREFS_MAX = 16 * 1024;

/** Security: a plain object of modest size; the page parses it defensively again. */
export function voicePrefsDocument(raw) {
  if (typeof raw !== "string" || raw.length > PREFS_MAX) throw new Error("Voice settings could not be kept.");
  const value = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Voice settings could not be kept.");
  return value;
}

export function installVoiceInput({ ipcMain, localOnly, placePage = () => false, prefsFile = null, log = () => {} }) {
  const localOrPlace = (channel, handler) => (event, ...args) => (placePage(event) ? handler : localOnly(channel, handler))(event, ...args);

  ipcMain.handle("voice-input:prefs:read", localOrPlace("voice-input:prefs:read", () => {
    if (!prefsFile) return null;
    try {
      return JSON.stringify(voicePrefsDocument(JSON.stringify(prefsFile.read())));
    } catch (error) {
      if (error?.code !== "ENOENT") log(`voice input: kept settings unreadable: ${error?.message ?? error}`);
      return null;
    }
  }));
  ipcMain.handle("voice-input:prefs:write", localOrPlace("voice-input:prefs:write", (_event, raw) => {
    if (!prefsFile) throw new Error("Voice settings could not be kept.");
    prefsFile.write(voicePrefsDocument(raw));
  }));
}
