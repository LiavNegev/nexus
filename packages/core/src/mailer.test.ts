import { describe, expect, it } from "vitest";
import { emailChangeMail, mailConfigured, sendMail } from "./mailer";

describe("mailer", () => {
  it("is configured only when both SMTP_URL and SMTP_FROM are set", () => {
    expect(mailConfigured({})).toBe(false);
    expect(mailConfigured({ SMTP_URL: "smtp://u:p@h:587" })).toBe(false);
    expect(mailConfigured({ SMTP_URL: "  ", SMTP_FROM: "a@b.test" })).toBe(false);
    expect(mailConfigured({ SMTP_URL: "smtp://u:p@h:587", SMTP_FROM: "a@b.test" })).toBe(true);
  });

  it("refuses to send without configuration", async () => {
    await expect(sendMail({ to: "x@example.test", subject: "s", text: "t" }, {})).rejects.toThrow("not configured");
  });

  it("writes the link into the mail in the person's language", () => {
    const link = "https://panel.test/api/v1/me/email/verify?token=abc";
    expect(emailChangeMail("en", link).text).toContain(link);
    expect(emailChangeMail("en", link).subject).toMatch(/Nexus/);
    expect(emailChangeMail("he", link).text).toContain(link);
    expect(emailChangeMail("he", link).subject).toMatch(/[א-ת]/);
  });
});
