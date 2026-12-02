import { BlockList, isIP } from "node:net";

// The address rule: a CONNECT is refused when its name resolves to nothing or to any address that is not public.
// Loopback, private, link-local, CGNAT, documentation and multicast addresses fall in these ranges, and so do
// Docker's host-gateway addresses in its default configurations. CIDR matching is Node's BlockList, not own code.

const REFUSED_IPV4: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

// IPv6 is allowed only inside global unicast and outside Teredo, documentation and 6to4, so every other block
// (unspecified, loopback, IPv4-mapped, NAT64, ULA, link-local, multicast) is refused without being listed.
const ALLOWED_IPV6: ReadonlyArray<readonly [string, number]> = [["2000::", 3]];
const REFUSED_IPV6: ReadonlyArray<readonly [string, number]> = [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
];

function blockListOf(
  subnets: ReadonlyArray<readonly [string, number]>,
  family: "ipv4" | "ipv6",
): BlockList {
  const list = new BlockList();
  for (const [network, prefix] of subnets) list.addSubnet(network, prefix, family);
  return list;
}

const refusedIpv4 = blockListOf(REFUSED_IPV4, "ipv4");
const allowedIpv6 = blockListOf(ALLOWED_IPV6, "ipv6");
const refusedIpv6 = blockListOf(REFUSED_IPV6, "ipv6");

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !refusedIpv4.check(address, "ipv4");
  if (version === 6)
    return allowedIpv6.check(address, "ipv6") && !refusedIpv6.check(address, "ipv6");
  return false;
}

/** The outcome of the address rule for one lookup answer. */
export type AddressDecision =
  | { readonly isAllowed: true; readonly address: string }
  | { readonly isAllowed: false; readonly address: string | null };

/**
 * Allowed only when the answer is not empty and every address is public; then the first IPv4 address in the
 * answer's order, else the first IPv6 one, because the `egress` network does not enable IPv6. A refusal
 * carries the first address that is not public, or `null` for an empty answer.
 */
export function decideAddress(addresses: readonly string[]): AddressDecision {
  const refused = addresses.find((address) => !isPublicAddress(address));
  if (refused !== undefined) return { isAllowed: false, address: refused };
  const chosen = addresses.find((address) => isIP(address) === 4) ?? addresses[0];
  if (chosen === undefined) return { isAllowed: false, address: null };
  return { isAllowed: true, address: chosen };
}
