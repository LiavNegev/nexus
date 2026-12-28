import { expect, it } from "vitest";
import { isPushEndpoint, validPushKeys, vapidSubject } from "./web-push";

it.each([
  "https://fcm.googleapis.com/fcm/send/abc:def",
  "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
  "https://web.push.apple.com/QGx",
  "https://wns2-par02p.notify.windows.com/w/?token=BQ",
])("accepts %s", (endpoint) => expect(isPushEndpoint(endpoint)).toBe(true));

it.each([
  "http://fcm.googleapis.com/fcm/send/abc",
  "https://127.0.0.1/x",
  "https://192.168.1.10:8123/api",
  "https://fcm.googleapis.com:8443/x",
  "https://fcm.googleapis.com.evil.test/x",
  "https://evilfcm.googleapis.com/x",
  "https://storage.googleapis.com/x",
  "https://user:pass@fcm.googleapis.com/x",
  "https://fcm.googleapis.com@127.0.0.1/x",
  "https://push.apple.com.evil.test/",
  "https://notify.windows.com.evil.test/",
  "file:///etc/passwd",
  "not a url",
  `https://fcm.googleapis.com/${"a".repeat(2000)}`,
])("refuses %s", (endpoint) => expect(isPushEndpoint(endpoint)).toBe(false));

it("checks the browser's keys", () => {
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
  const auth = Buffer.alloc(16, 2).toString("base64url");
  expect(validPushKeys({ p256dh, auth })).toBe(true);
  expect(validPushKeys({ p256dh: auth, auth })).toBe(false);
  expect(validPushKeys({ p256dh, auth: "short" })).toBe(false);
});

it("names itself by its https address", () => {
  expect(vapidSubject({ PANEL_URL: "http://192.0.2.1:3080", PANEL_TRUSTED_ORIGINS: "https://nexus.example.test" })).toBe("https://nexus.example.test");
  expect(vapidSubject({})).toMatch(/^https:/);
});
