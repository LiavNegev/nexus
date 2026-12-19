import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { broadcastAppUpdate, fetchAccessToken, signAssertion, type ServiceAccount } from "./push";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const account: ServiceAccount = { project_id: "demo-proj", client_email: "svc@demo.iam.example", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
const update = { versionCode: 9, versionName: "2.0" };

function fakeFetch(fcm: (token: string) => { status: number; body?: unknown }) {
  const calls: { url: string; body: string; auth?: string }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const body = String(init.body);
    calls.push({ url, body, auth: (init.headers as Record<string, string>)?.Authorization });
    if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
    const reply = fcm(JSON.parse(body).message.token);
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("service-account JWT", () => {
  it("is RS256 signed over the right claims", () => {
    const jwt = signAssertion(account, 1000);
    const [h, c, s] = jwt.split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toMatchObject({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", iat: 1000, exp: 4600 });
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });
  it("exchanges it for an access token", async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 200 }));
    expect(await fetchAccessToken(account, { fetch: impl })).toBe("tok");
    expect(calls[0]!.body).toContain("jwt-bearer");
  });
});

describe("broadcastAppUpdate", () => {
  it("sends a data message to each token and reports dead ones", async () => {
    const { impl, calls } = fakeFetch((token) => {
      if (token === "dead") return { status: 404, body: { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } } };
      if (token === "broken") return { status: 500, body: { error: { status: "INTERNAL" } } };
      return { status: 200 };
    });
    const result = await broadcastAppUpdate(account, ["ok", "dead", "broken"], update, { fetch: impl, fcmBase: "http://fcm.test" });
    expect(result).toEqual({ sent: 1, failed: 1, dead: ["dead"] });
    const sent = calls.find((c) => c.url.startsWith("http://fcm.test/v1/projects/demo-proj/messages:send"))!;
    expect(sent.auth).toBe("Bearer tok");
    expect(JSON.parse(sent.body).message.data).toEqual({ type: "app_update", versionCode: "9", versionName: "2.0" });
  });
  it("does not even ask Google for a token when there are no devices", async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 200 }));
    expect(await broadcastAppUpdate(account, [], update, { fetch: impl })).toEqual({ sent: 0, failed: 0, dead: [] });
    expect(calls).toHaveLength(0);
  });
});
