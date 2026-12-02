import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import layoutSchema from "../../../../contracts/layout.schema.json";
import { ADMIN_ONLY_BLOCKS, overlaps, type Layout, type Role } from "./grid";

export * from "./grid";

/**
 * Custom-space layouts (ADR-011). The rules live in contracts/layout.schema.json, which the
 * web app and the Android app share; this file loads that file and adds the few checks a
 * JSON Schema cannot express (unique ids, blocks inside the grid, no overlap, admin-only).
 */

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateSchema = ajv.compile(layoutSchema);

export type LayoutResult = { ok: true; layout: Layout } | { ok: false; errors: string[] };

function schemaErrors(): string[] {
  // oneOf reports every branch that failed; the "type" const failures of the other branches are noise.
  const errors = (validateSchema.errors ?? []).filter((e) => !(e.keyword === "const" && e.instancePath.endsWith("/type")));
  const messages = errors.map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`);
  return [...new Set(messages)].slice(0, 20);
}

/** Validates against the contract file plus the extra rules. `role` decides who may place server.stats. */
export function validateLayout(json: unknown, role: Role): LayoutResult {
  if (!validateSchema(json)) {
    const details = schemaErrors();
    return { ok: false, errors: details.length ? details : ["layout does not match the schema"] };
  }
  const layout = json as unknown as Layout;
  const errors: string[] = [];

  const seen = new Set<string>();
  for (const block of layout.blocks) {
    if (seen.has(block.id)) errors.push(`duplicate block id "${block.id}"`);
    seen.add(block.id);
    const { x, w } = block.grid;
    if (x + w > layout.columns) errors.push(`block "${block.id}" does not fit in ${layout.columns} columns (x ${x} + w ${w})`);
    if (ADMIN_ONLY_BLOCKS.includes(block.type) && role !== "admin") errors.push(`block "${block.id}": ${block.type} is only for admins`);
  }
  for (let i = 0; i < layout.blocks.length; i++) {
    for (let j = i + 1; j < layout.blocks.length; j++) {
      const a = layout.blocks[i]!;
      const b = layout.blocks[j]!;
      if (overlaps(a.grid, b.grid)) errors.push(`blocks "${a.id}" and "${b.id}" overlap`);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, layout };
}

