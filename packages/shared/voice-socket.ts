const VOICE_SOCKET = /^\/api\/voice\/(?:call\/[\w-]{1,120}\/sound|dictation)$/;

/** The sockets that carry a person's sound: a call's, and dictation's. The phone app's page may open these with its session in the address. */
export const isVoiceSocket = (path: string): boolean => VOICE_SOCKET.test(path);
