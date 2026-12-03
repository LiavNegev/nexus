import { createTransport } from "nodemailer";

/**
 * Optional outgoing mail (ADR-021). Configured only by SMTP_URL (e.g. smtp://user:pass@host:587,
 * smtps:// for implicit TLS) and SMTP_FROM; without them `mailConfigured()` is false and the
 * features that would send mail fall back to a mail-free behaviour. The URL holds a password:
 * it is never logged.
 */

export const mailConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => Boolean(env.SMTP_URL?.trim() && env.SMTP_FROM?.trim());

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export async function sendMail(mail: Mail, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (!mailConfigured(env)) throw new Error("SMTP is not configured");
  const transport = createTransport(env.SMTP_URL!.trim());
  await transport.sendMail({ from: env.SMTP_FROM!.trim(), to: mail.to, subject: mail.subject, text: mail.text });
}

/** The verification mail in the person's language; plain text, the link alone on its own line. */
export function emailChangeMail(locale: "he" | "en", link: string): Pick<Mail, "subject" | "text"> {
  if (locale === "he") {
    return {
      subject: "אישור כתובת האימייל החדשה ב-Nexus",
      text: `התקבלה בקשה להחליף את כתובת האימייל של החשבון שלך ב-Nexus לכתובת זו.\nכדי לאשר, פתחו את הקישור (תקף ל-24 שעות, שימוש חד-פעמי):\n\n${link}\n\nאם לא ביקשתם זאת, התעלמו מההודעה ולא ישתנה דבר.\n\n---\n\nSomeone asked to change the e-mail address of your Nexus account to this one. Open the link above to confirm (valid for 24 hours, single use). If this was not you, ignore this message and nothing changes.`,
    };
  }
  return {
    subject: "Confirm your new Nexus e-mail address",
    text: `Someone asked to change the e-mail address of your Nexus account to this one.\nTo confirm, open the link below (valid for 24 hours, single use):\n\n${link}\n\nIf this was not you, ignore this message and nothing changes.`,
  };
}
