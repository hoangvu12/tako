export function keepUdpCandidatesFrom(sdp: string, address: string): string;
export function watchForOtherPath(pc: RTCPeerConnection, path: { own: string; peer?: string }, onLeftPath: () => void): void;
export function candidatesGathered(pc: RTCPeerConnection): Promise<void>;
