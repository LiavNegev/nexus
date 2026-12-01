import type { AppDefinition } from "./types";

// Checks what the user typed in an install form against the fields the app
// declares. Runs twice: in the web app (to answer the form) and again in the
// agent (which never trusts what it reads from the database).

export type FieldValues = Record<string, string | boolean>;

export type FieldCheck =
  | { ok: true; fields: FieldValues; passwords: Record<string, string> }
  | { ok: false; errors: { key: string; error: "required" | "invalid" | "too_short" | "unknown" }[] };

/** Letters, digits and . _ @ - only: these values end up inside environment variables. */
const SAFE_TEXT = /^[\p{L}\p{N}._@-]+$/u;
const CONTROL = /[\u0000-\u001f\u007f]/;

export function validateFields(app: AppDefinition, input: unknown): FieldCheck {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const fields: FieldValues = {};
  const passwords: Record<string, string> = {};
  const errors: Extract<FieldCheck, { ok: false }>["errors"] = [];
  const declared = new Set((app.fields ?? []).map((field) => field.key));

  for (const key of Object.keys(raw)) if (!declared.has(key)) errors.push({ key, error: "unknown" });

  for (const field of app.fields ?? []) {
    const value = raw[field.key];
    switch (field.type) {
      case "string": {
        const text = typeof value === "string" && value.trim() ? value.trim() : field.default;
        if (text.length > (field.maxLength ?? 64) || !SAFE_TEXT.test(text)) errors.push({ key: field.key, error: "invalid" });
        else fields[field.key] = text;
        break;
      }
      case "password": {
        if (typeof value !== "string" || value.length === 0) errors.push({ key: field.key, error: "required" });
        else if (value.length < field.minLength) errors.push({ key: field.key, error: "too_short" });
        else if (value.length > 128 || CONTROL.test(value)) errors.push({ key: field.key, error: "invalid" });
        else passwords[field.key] = value;
        break;
      }
      case "enum": {
        const choice = value === undefined ? field.default : value;
        if (typeof choice !== "string" || !field.options.some((option) => option.value === choice)) errors.push({ key: field.key, error: "invalid" });
        else fields[field.key] = choice;
        break;
      }
      case "boolean": {
        if (value !== undefined && typeof value !== "boolean") errors.push({ key: field.key, error: "invalid" });
        else fields[field.key] = value ?? field.default;
        break;
      }
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, fields, passwords };
}

/** A port the user asked for: a whole number outside the privileged range. */
export function isValidHostPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1024 && value <= 65535;
}
