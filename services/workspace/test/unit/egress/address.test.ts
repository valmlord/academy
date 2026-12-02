import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decideAddress, isPublicAddress } from "../../../src/egress/address.js";

// First, a middle and the last address of every refused IPv4 range.
const REFUSED_IPV4_ROWS = [
  ["0.0.0.0", "0.128.0.1", "0.255.255.255"],
  ["10.0.0.0", "10.128.0.1", "10.255.255.255"],
  ["100.64.0.0", "100.96.0.1", "100.127.255.255"],
  ["127.0.0.0", "127.0.0.1", "127.255.255.255"],
  ["169.254.0.0", "169.254.169.254", "169.254.255.255"],
  ["172.16.0.0", "172.24.0.1", "172.31.255.255"],
  ["192.0.0.0", "192.0.0.128", "192.0.0.255"],
  ["192.0.2.0", "192.0.2.128", "192.0.2.255"],
  ["192.88.99.0", "192.88.99.128", "192.88.99.255"],
  ["192.168.0.0", "192.168.128.1", "192.168.255.255"],
  ["198.18.0.0", "198.19.0.1", "198.19.255.255"],
  ["198.51.100.0", "198.51.100.128", "198.51.100.255"],
  ["203.0.113.0", "203.0.113.128", "203.0.113.255"],
  ["224.0.0.0", "232.0.0.1", "239.255.255.255"],
  ["240.0.0.0", "248.0.0.1", "255.255.255.255"],
].flat();

const REFUSED_CIDRS_IPV4: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 8],
  [0x0a000000, 8],
  [0x64400000, 10],
  [0x7f000000, 8],
  [0xa9fe0000, 16],
  [0xac100000, 12],
  [0xc0000000, 24],
  [0xc0000200, 24],
  [0xc0586300, 24],
  [0xc0a80000, 16],
  [0xc6120000, 15],
  [0xc6336400, 24],
  [0xcb007100, 24],
  [0xe0000000, 4],
  [0xf0000000, 4],
];

function dotted(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join(".");
}

function hex16(value: number): string {
  return value.toString(16);
}

describe("U-egress-address", () => {
  it.each(REFUSED_IPV4_ROWS)("refuses the IPv4 address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    "2001::1",
    "2001:db8::1",
    "2002::1",
    "3fff::1",
    "::",
    "::1",
    "fc00::1",
    "fd00::1",
    "fdc4:f303:9324::254",
    "fe80::1",
    "fe80::1%eth0",
    "ff02::1",
    "64:ff9b::a00:1",
  ])("refuses the IPv6 address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["192.168.65.254", "172.17.0.1"])(
    "refuses the Docker host-gateway address %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    },
  );

  it.each(["160.79.104.10", "104.16.5.34", "1.1.1.1", "2607:6bc0::10"])(
    "accepts the public address %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it.each(["localhost", "", "1.2.3", "::g"])(
    "refuses %j, which is not an IP address",
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    },
  );

  it("P1: refuses every IPv4 address inside a refused range", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...REFUSED_CIDRS_IPV4),
        fc.integer({ min: 0, max: 0xffffffff }),
        ([network, prefix], hostBits) => {
          const hostMask = prefix === 32 ? 0 : 0xffffffff >>> prefix;
          const address = dotted((network | (hostBits & hostMask)) >>> 0);
          expect(isPublicAddress(address)).toBe(false);
        },
      ),
    );
  });

  it("P2: refuses every IPv4-mapped IPv6 address, dotted or hex", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), (value) => {
        const high = value >>> 16;
        const low = value & 0xffff;
        expect(isPublicAddress(`::ffff:${dotted(value)}`)).toBe(false);
        expect(isPublicAddress(`::ffff:${hex16(high)}:${hex16(low)}`)).toBe(false);
      }),
    );
  });

  it("P3: refuses every IPv6 address outside 2000::/3", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffff }).filter((first) => first >>> 13 !== 0b001),
        fc.array(fc.integer({ min: 0, max: 0xffff }), { minLength: 7, maxLength: 7 }),
        (first, rest) => {
          const address = [first, ...rest].map(hex16).join(":");
          expect(isPublicAddress(address)).toBe(false);
        },
      ),
    );
  });
});

describe("U-egress-address decideAddress", () => {
  it("refuses an empty answer with no address", () => {
    expect(decideAddress([])).toEqual({ isAllowed: false, address: null });
  });

  it("refuses an answer that mixes public and private addresses, naming the private one", () => {
    expect(decideAddress(["160.79.104.10", "10.0.0.1"])).toEqual({
      isAllowed: false,
      address: "10.0.0.1",
    });
  });

  it("picks the first IPv4 address of an all-public answer, else the first IPv6 one", () => {
    expect(decideAddress(["2607:6bc0::10", "160.79.104.10", "1.1.1.1"])).toEqual({
      isAllowed: true,
      address: "160.79.104.10",
    });
    expect(decideAddress(["2607:6bc0::10"])).toEqual({ isAllowed: true, address: "2607:6bc0::10" });
  });
});
