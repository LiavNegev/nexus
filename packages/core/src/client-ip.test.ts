import { describe, expect, it } from "vitest";
import { clientIp } from "./audit";
import { PEER_HEADER, normalizeIp, parseTrustedProxies, rateLimitKey, resolveClientIp } from "./client-ip";
import { clientKey } from "./security";

const gateway = parseTrustedProxies("172.18.0.1");
const h = (init: Record<string, string>) => new Headers(init);

describe("parseTrustedProxies", () => {
  it("reads IPs and CIDR ranges, comma or space separated", () => {
    const t = parseTrustedProxies("172.18.0.1, 10.0.0.0/8 fd00::/8");
    expect(t.nets).toHaveLength(3);
    expect(t.invalid).toEqual([]);
  });
  it("collects typos instead of trusting them", () => {
    const t = parseTrustedProxies("172.18.0.1,banana,10.0.0.0/33,1.2.3.4/x");
    expect(t.nets).toHaveLength(1);
    expect(t.invalid).toEqual(["banana", "10.0.0.0/33", "1.2.3.4/x"]);
  });
  it("empty trusts nothing", () => {
    expect(parseTrustedProxies("").nets).toEqual([]);
    expect(parseTrustedProxies(undefined).nets).toEqual([]);
  });
});

describe("normalizeIp", () => {
  it("accepts v4 and v6, maps ::ffff: to v4, rejects junk", () => {
    expect(normalizeIp("203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("::ffff:172.18.0.1")).toBe("172.18.0.1");
    expect(normalizeIp("2001:DB8::1")).toBe("2001:db8:0:0:0:0:0:1");
    for (const bad of ["", "<script>", "1.2.3", "1.2.3.256", "1.2.3.4, 5.6.7.8", "a:b", null, undefined]) expect(normalizeIp(bad)).toBeNull();
  });
});

describe("resolveClientIp", () => {
  it("uses the TCP peer and ignores forged headers from an untrusted peer (LAN client)", () => {
    const lan = { [PEER_HEADER]: "192.168.1.50" };
    expect(resolveClientIp(h(lan), gateway)).toBe("192.168.1.50");
    expect(resolveClientIp(h({ ...lan, "cf-connecting-ip": "6.6.6.6" }), gateway)).toBe("192.168.1.50");
    expect(resolveClientIp(h({ ...lan, "x-forwarded-for": "6.6.6.6" }), gateway)).toBe("192.168.1.50");
  });
  it("does not change the bucket of a LAN client that sends CF-Connecting-IP / X-Forwarded-For", () => {
    const honest = rateLimitKey(h({ [PEER_HEADER]: "192.168.1.50" }), gateway);
    const lying = rateLimitKey(h({ [PEER_HEADER]: "192.168.1.50", "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }), gateway);
    expect(lying).toBe(honest);
  });
  it("believes CF-Connecting-IP from the trusted proxy", () => {
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1", "cf-connecting-ip": "203.0.113.9" }), gateway)).toBe("203.0.113.9");
    expect(resolveClientIp(h({ [PEER_HEADER]: "::ffff:172.18.0.1", "cf-connecting-ip": "203.0.113.9" }), gateway)).toBe("203.0.113.9");
  });
  it("prefers CF-Connecting-IP over X-Forwarded-For from the trusted proxy", () => {
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1", "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "5.5.5.5" }), gateway)).toBe("203.0.113.9");
  });
  it("without CF-Connecting-IP, walks X-Forwarded-For from the right past trusted hops (Tailscale serve)", () => {
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1", "x-forwarded-for": "6.6.6.6, 100.64.0.7" }), gateway)).toBe("100.64.0.7");
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1", "x-forwarded-for": "100.64.0.7, 172.18.0.1" }), gateway)).toBe("100.64.0.7");
  });
  it("falls back to the peer when the proxy sends nothing usable", () => {
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1" }), gateway)).toBe("172.18.0.1");
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1", "cf-connecting-ip": "nonsense", "x-forwarded-for": "nonsense" }), gateway)).toBe("172.18.0.1");
  });
  it("trusts nothing when TRUSTED_PROXY_IPS is empty", () => {
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.18.0.1", "cf-connecting-ip": "203.0.113.9" }), parseTrustedProxies(""))).toBe("172.18.0.1");
  });
  it("matches CIDR ranges", () => {
    const net = parseTrustedProxies("172.16.0.0/12");
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.20.5.1", "cf-connecting-ip": "203.0.113.9" }), net)).toBe("203.0.113.9");
    expect(resolveClientIp(h({ [PEER_HEADER]: "172.32.0.1", "cf-connecting-ip": "203.0.113.9" }), net)).toBe("172.32.0.1");
  });
  it("is null (and 'unknown' as a key) when the peer is not known, whatever the client claims", () => {
    const claims = h({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" });
    expect(resolveClientIp(claims, gateway)).toBeNull();
    expect(rateLimitKey(claims, gateway)).toBe("unknown");
    expect(resolveClientIp(h({ [PEER_HEADER]: "garbage" }), gateway)).toBeNull();
  });
  it("groups an IPv6 client by its /64 for rate limits", () => {
    const a = rateLimitKey(h({ [PEER_HEADER]: "2001:db8:1:2::1" }), gateway);
    const b = rateLimitKey(h({ [PEER_HEADER]: "2001:db8:1:2:aaaa::9" }), gateway);
    const c = rateLimitKey(h({ [PEER_HEADER]: "2001:db8:1:3::1" }), gateway);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("default entry points use the environment", () => {
  it("clientKey and clientIp ignore client-sent headers without a peer", () => {
    const forged = h({ "x-forwarded-for": "203.0.113.7", "cf-connecting-ip": "203.0.113.7" });
    expect(clientKey(forged)).toBe("unknown");
    expect(clientIp(forged)).toBeNull();
    expect(clientIp(h({ [PEER_HEADER]: "192.168.1.9", "x-forwarded-for": "203.0.113.7" }))).toBe("192.168.1.9");
  });
});
