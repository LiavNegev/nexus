import type { ScraperOptions } from "israeli-bank-scrapers";
import { LoginResults } from "israeli-bank-scrapers/lib/scrapers/base-scraper-with-browser.js";
import * as yahavModule from "israeli-bank-scrapers/lib/scrapers/yahav.js";
import { readCurrentBalance } from "./yahav-statement";

// Bank Yahav's site answers the login button in place: a wrong-password dialog,
// a one-time-code step or a message all appear without a page navigation. The
// library waits for a navigation after the click, so every one of those ends
// in a bare "Navigation timeout". This subclass replaces that single wait with a
// watch on the page itself, recognises each outcome and reports it in words.

const DIGITAL_HOST = "digital.yahav.co.il";
const LOGIN_WAIT_MS = 90_000;
const POLL_MS = 500;

/** What the page shows at one moment after the login button was pressed. */
export interface LoginSnapshot {
  url: string;
  /** The logged-in home page's account box. */
  accountDetails: boolean;
  /** The forced "change your password" form. */
  changePassword: boolean;
  /** A jQuery UI dialog, which Yahav uses for login errors. */
  dialog: boolean;
  dialogText: string;
  /** A visible input that looks like a one-time-code field. */
  otpInput: boolean;
  /** The bank's message box shown after some logins. */
  bankMessages: boolean;
  spinner: boolean;
  /** Visible headings and alerts, digits masked, for the error message. */
  messageText: string;
}

export type LoginState =
  | { kind: "logged_in" }
  | { kind: "change_password" }
  | { kind: "invalid_credentials" }
  | { kind: "blocked"; text: string }
  | { kind: "message"; text: string }
  | { kind: "otp" }
  | { kind: "waiting" };

export function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).host : "";
  } catch {
    return "";
  }
}

/** Host, path and in-app route, without the query string and with digits masked. */
export function describeUrl(url: string | undefined): string {
  try {
    if (!url) return "an empty page";
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}${parsed.hash.split("?")[0]}`.replace(/\d/g, "#");
  } catch {
    return "an unknown page";
  }
}

/** Inside the logged-in app (its routes start at #/main), past every login step. */
export function inLoggedInApp(url: string | undefined): boolean {
  try {
    return url !== undefined && new URL(url).host === DIGITAL_HOST && new URL(url).hash.startsWith("#/main");
  } catch {
    return false;
  }
}

export function classifyLogin(snapshot: LoginSnapshot): LoginState {
  if (snapshot.changePassword) return { kind: "change_password" };
  // Logged in wins over anything else on the page: a promotion dialog or a
  // "branch code" field on the home page is not a login problem.
  if (hostOf(snapshot.url) === DIGITAL_HOST && snapshot.accountDetails && !snapshot.spinner) return { kind: "logged_in" };
  if (snapshot.dialog) {
    const text = snapshot.dialogText;
    if (/נחסם|חסום|נעול|blocked|locked/i.test(text)) return { kind: "blocked", text };
    // An empty dialog is what the library itself has always read as a wrong password.
    if (!text || /שגוי|אינם נכונים|אינו נכון|לא נכונ|אינם תקינים|אינו תקין|לא תקינ|incorrect|invalid|wrong/i.test(text)) {
      return { kind: "invalid_credentials" };
    }
    return { kind: "message", text };
  }
  if (snapshot.otpInput && !inLoggedInApp(snapshot.url)) return { kind: "otp" };
  return { kind: "waiting" };
}

const SELECTORS = {
  accountDetails: ".account-details",
  changePassword: "input#ef_req_parameter_old_credential",
  dialogButtons: ".ui-dialog-buttons",
  bankMessages: ".messaging-links-container",
  bankMessagesClose: ".link-1",
  spinner: ".loading-bar-spinner",
};

// Runs inside the page. It is plain JavaScript text on purpose: a function would be
// rewritten by tsx (which keeps function names through a helper the page lacks).
export const READ_PAGE = `(() => {
  const s = ${JSON.stringify(SELECTORS)};
  const visible = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0;
  };
  const clean = (text, max) => (text || "").replace(/\\s+/g, " ").replace(/\\d/g, "#").trim().slice(0, max);
  const dialogButtons = Array.from(document.querySelectorAll(s.dialogButtons)).find(visible) || null;
  const dialog = dialogButtons ? dialogButtons.closest(".ui-dialog") : null;
  const content = dialog ? dialog.querySelector(".ui-dialog-content") : null;
  const dialogText = clean(content ? content.textContent : dialog ? dialog.textContent : "", 200);
  const otpInput = Array.from(document.querySelectorAll(
    'input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[name*="sms" i], input[id*="sms" i], input[name*="code" i], input[id*="code" i]'
  )).some((el) => visible(el) && el.type !== "hidden");
  const messageText = Array.from(document.querySelectorAll('[role="alert"], [role="dialog"], .ui-dialog, .alert, .error, .modal, h1, h2, h3'))
    .filter(visible).map((el) => clean(el.textContent, 80)).filter(Boolean).slice(0, 4).join(" | ");
  return {
    url: location.href,
    accountDetails: visible(document.querySelector(s.accountDetails)),
    changePassword: document.querySelector(s.changePassword) !== null,
    dialog: dialogButtons !== null,
    dialogText,
    otpInput,
    bankMessages: visible(document.querySelector(s.bankMessages)),
    spinner: visible(document.querySelector(s.spinner)),
    messageText: messageText.slice(0, 240),
  };
})()`;

// The statement on screen: which account it belongs to, if the page says, and
// the text of every cell of every row, read the same way the library reads them.
const READ_STATEMENT = `(() => {
  const text = (selector) => {
    const el = document.querySelector(selector);
    return el && el.textContent ? el.textContent.trim() : null;
  };
  return {
    shownAccount: text('form[name="formPortfolioSelect"] .selected-item-top') || text("span.portfolio-value"),
    rows: Array.from(document.querySelectorAll(".list-item-holder .entire-content-ctr")).map((row) =>
      Array.from(row.getElementsByTagName("div")).map((cell) => cell.innerText || "")
    ),
  };
})()`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The library is CommonJS: depending on the loader, its class arrives as the
// module's default export or as that export's own "default".
function unwrapDefault<T>(module: { default: T }): T {
  const value = module.default as unknown;
  return (typeof value === "object" && value !== null && "default" in value ? (value as { default: T }).default : value) as T;
}
const YahavScraper = unwrapDefault(yahavModule);

type YahavCredentials = Parameters<InstanceType<typeof YahavScraper>["getLoginOptions"]>[0];

export interface PanelYahavOptions {
  /** Receives one line per change of login state. Never given credentials or amounts. */
  log?: (line: string) => void;
}

export class PanelYahavScraper extends YahavScraper {
  private readonly log: (line: string) => void;

  constructor(options: ScraperOptions, panel: PanelYahavOptions = {}) {
    super(options);
    this.log = panel.log ?? (() => {});
  }

  override getLoginOptions(credentials: YahavCredentials) {
    const options = super.getLoginOptions(credentials);
    const success = options.possibleResults[LoginResults.Success] ?? [];
    return {
      ...options,
      postAction: () => this.waitForLoginOutcome(),
      possibleResults: {
        ...options.possibleResults,
        // The library accepts only one exact address as the home page.
        [LoginResults.Success]: [
          async () => hostOf(this.page.url()) === DIGITAL_HOST && (await this.page.$(SELECTORS.accountDetails)) !== null,
          ...success,
        ],
      },
    };
  }

  /** The library returns no balance for Yahav: read it from the running-balance column. */
  override async fetchData() {
    const result = await super.fetchData();
    // The library visits the accounts in order, so the statement left on screen is the last one's.
    const account = result.accounts.at(-1);
    if (!result.success || !account) return result;
    try {
      const shown = (await this.page.evaluate(READ_STATEMENT)) as { shownAccount: string | null; rows: string[][] };
      if (shown.shownAccount !== null && shown.shownAccount !== account.accountNumber) {
        this.log("balance not read: the statement on screen belongs to another account");
        return result;
      }
      const read = readCurrentBalance(shown.rows);
      if (read.ok) {
        account.balance = read.balance;
        this.log(`balance read from the statement (checked against ${read.checkedPairs} row pairs)`);
      } else {
        this.log(`balance not read: ${read.reason} (${read.agreeing} of ${read.checkedPairs} row pairs agree)`);
      }
    } catch (error) {
      this.log(`balance not read: ${error instanceof Error ? error.message : String(error)}`);
    }
    return result;
  }

  private async waitForLoginOutcome(): Promise<void> {
    const deadline = Date.now() + LOGIN_WAIT_MS;
    let messagesClosed = false;
    let lastLine = "";
    let snapshot: LoginSnapshot | null = null;

    while (Date.now() < deadline) {
      // Reading fails while a new document is loading; the next round tries again.
      snapshot = await this.page.evaluate(READ_PAGE).then((value) => value as LoginSnapshot, () => snapshot);
      if (snapshot) {
        if (hostOf(snapshot.url) === DIGITAL_HOST && snapshot.bankMessages && !messagesClosed) {
          messagesClosed = true;
          this.log("closing the bank's messages");
          await this.page.click(SELECTORS.bankMessagesClose).catch(() => undefined);
          continue;
        }
        const state = classifyLogin(snapshot);
        const line = `${state.kind} at ${describeUrl(snapshot.url)}`;
        if (line !== lastLine) {
          this.log(line);
          lastLine = line;
        }
        switch (state.kind) {
          // The library's own result checks recognise these three.
          case "logged_in":
          case "change_password":
          case "invalid_credentials":
            return;
          case "blocked":
            throw new Error(`[blocked] Bank Yahav says: ${state.text}`);
          case "message":
            throw new Error(`[provider_error] Bank Yahav showed a message: ${state.text}`);
          case "otp":
            throw new Error("[otp_required] Bank Yahav asks for a one-time code. Entering it from the panel is not built yet.");
          case "waiting":
            break;
        }
      }
      await sleep(POLL_MS);
    }

    const where = describeUrl(snapshot?.url);
    // Headings inside the bank's site can greet the customer by name: only quote the login pages.
    const says = snapshot?.messageText && hostOf(snapshot.url) !== DIGITAL_HOST ? `; the page shows: ${snapshot.messageText}` : "";
    throw new Error(`[timeout] Bank Yahav did not finish logging in within ${LOGIN_WAIT_MS / 1000} seconds (stopped at ${where}${says})`);
  }
}
