import type { BlockList } from "node:net";
import type { networkInterfaces } from "node:os";

export type AddressClass = "public" | "loopback" | "this-machine" | "private" | "link-local" | "metadata" | "reserved";
export declare const NOT_PUBLIC_NETWORKS: readonly [network: string, prefix: number][];
export declare const LINK_LOCAL_AND_METADATA_NETWORKS: readonly [network: string, prefix: number][];
export declare function ownAddresses(interfaces?: ReturnType<typeof networkInterfaces>): BlockList;
export declare function ownSubnets(interfaces?: ReturnType<typeof networkInterfaces>): BlockList;
export declare function addressClass(raw: string, own?: BlockList): AddressClass;
export declare function listed(list: BlockList, raw: string): boolean;
