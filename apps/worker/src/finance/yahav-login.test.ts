import { describe, expect, it } from "vitest";
import { classifyLogin, describeUrl, type LoginSnapshot } from "./yahav";

const HOME = "https://digital.yahav.co.il/BaNCSDigitalUI/app/index.html#/main/home";
const LOGIN = "https://login.yahav.co.il/login/";

const snapshot = (overrides: Partial<LoginSnapshot> = {}): LoginSnapshot => ({
  url: LOGIN,
  accountDetails: false,
  changePassword: false,
  dialog: false,
  dialogText: "",
  otpInput: false,
  bankMessages: false,
  spinner: false,
  messageText: "",
  ...overrides,
});

describe("classifyLogin", () => {
  it("waits while the login page has not answered", () => {
    expect(classifyLogin(snapshot())).toEqual({ kind: "waiting" });
  });

  it("is logged in once the home page shows the account box and stopped loading", () => {
    expect(classifyLogin(snapshot({ url: HOME, accountDetails: true }))).toEqual({ kind: "logged_in" });
    expect(classifyLogin(snapshot({ url: HOME, accountDetails: true, spinner: true }))).toEqual({ kind: "waiting" });
    expect(classifyLogin(snapshot({ url: HOME }))).toEqual({ kind: "waiting" });
  });

  it("does not trust an account box on another site", () => {
    expect(classifyLogin(snapshot({ url: LOGIN, accountDetails: true }))).toEqual({ kind: "waiting" });
  });

  it("reads a wrong-password dialog, and an empty dialog, as invalid credentials", () => {
    expect(classifyLogin(snapshot({ dialog: true, dialogText: "פרטי הזיהוי שגויים" }))).toEqual({ kind: "invalid_credentials" });
    expect(classifyLogin(snapshot({ dialog: true }))).toEqual({ kind: "invalid_credentials" });
  });

  it("tells a blocked user apart from a wrong password", () => {
    expect(classifyLogin(snapshot({ dialog: true, dialogText: "המשתמש נחסם, יש לפנות לסניף" }))).toEqual({
      kind: "blocked",
      text: "המשתמש נחסם, יש לפנות לסניף",
    });
  });

  it("passes any other dialog on as the bank's own message", () => {
    expect(classifyLogin(snapshot({ dialog: true, dialogText: "האתר בתחזוקה" }))).toEqual({ kind: "message", text: "האתר בתחזוקה" });
  });

  it("recognises a one-time-code step, also on the bank's own authentication page", () => {
    expect(classifyLogin(snapshot({ otpInput: true }))).toEqual({ kind: "otp" });
    expect(classifyLogin(snapshot({ url: "https://digital.yahav.co.il/BaNCSDigitalUI/app/index.html#/authentication", otpInput: true }))).toEqual({
      kind: "otp",
    });
  });

  it("does not mistake a code field inside the logged-in app for a login step", () => {
    expect(classifyLogin(snapshot({ url: HOME, accountDetails: true, otpInput: true }))).toEqual({ kind: "logged_in" });
    // Still loading the home page: keep waiting rather than call it a code step.
    expect(classifyLogin(snapshot({ url: HOME, otpInput: true }))).toEqual({ kind: "waiting" });
  });

  it("is logged in even with a dialog over the home page", () => {
    expect(classifyLogin(snapshot({ url: HOME, accountDetails: true, dialog: true, dialogText: "מבצע חדש" }))).toEqual({ kind: "logged_in" });
  });

  it("puts a forced password change first", () => {
    expect(classifyLogin(snapshot({ changePassword: true, dialog: true }))).toEqual({ kind: "change_password" });
  });
});

describe("describeUrl", () => {
  it("keeps host, path and route, drops the query and masks digits", () => {
    expect(describeUrl("https://digital.yahav.co.il/app/index.html?token=abc123#/main/acc/4567?x=1")).toBe("digital.yahav.co.il/app/index.html#/main/acc/####");
  });

  it("copes with nothing to describe", () => {
    expect(describeUrl(undefined)).toBe("an empty page");
    expect(describeUrl("not a url")).toBe("an unknown page");
  });
});
