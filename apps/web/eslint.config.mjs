import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// ADR-013: the UI is RTL-first, so direction is always logical (start/end), never left/right.
const PHYSICAL = [
  [/(?:^|[\s:])-?m[lr]-/, "ml-/mr- -> ms-/me-"],
  [/(?:^|[\s:])-?p[lr]-/, "pl-/pr- -> ps-/pe-"],
  [/(?:^|[\s:])-?(?:left|right)-/, "left-/right- -> start-/end-"],
  [/(?:^|[\s:])text-(?:left|right)(?![\w-])/, "text-left/right -> text-start/end"],
  [/(?:^|[\s:])border-[lr](?![a-z])/, "border-l/r -> border-s/e"],
  [/(?:^|[\s:])rounded-(?:l|r|tl|tr|bl|br)(?![a-z])/, "rounded-l/r -> rounded-s/e (corners: rounded-ss/se/es/ee)"],
  [/(?:^|[\s:])float-(?:left|right)(?![\w-])/, "float-left/right -> float-start/end"],
];
const PHYSICAL_STYLE_KEYS = /^(?:margin|padding|border)(?:Left|Right)$|^(?:left|right)$/;

const logicalCss = {
  meta: { type: "problem", schema: [], messages: { physical: "Physical direction class `{{token}}` ({{hint}}). Use the logical one (ADR-013).", style: "Inline `{{key}}` is physical. Use the logical property (marginInlineStart, insetInlineEnd, ...) (ADR-013)." } },
  create(context) {
    const check = (node, text) => {
      for (const [pattern, hint] of PHYSICAL) {
        const m = pattern.exec(text);
        if (m) context.report({ node, messageId: "physical", data: { token: m[0].trim(), hint } });
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? "");
      },
      "JSXAttribute[name.name='style'] Property"(node) {
        const key = node.key.type === "Identifier" ? node.key.name : node.key.type === "Literal" ? String(node.key.value) : "";
        if (PHYSICAL_STYLE_KEYS.test(key)) context.report({ node, messageId: "style", data: { key } });
      },
    };
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    plugins: { local: { rules: { "logical-css": logicalCss } } },
    rules: { "local/logical-css": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
