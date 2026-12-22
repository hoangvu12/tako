export function onlyFrom(sdp: string, address: string): string;
export function keepToPath(pc: RTCPeerConnection, path: { own: string; peer: string }, onOther: () => void): void;
export function candidatesGathered(pc: RTCPeerConnection): Promise<void>;
