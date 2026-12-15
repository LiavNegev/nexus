/**
 * The direction a piece of user text reads in, from its first "strong" letter, the same rule
 * the browser applies for dir="auto". Use it where the text has to steer more than its own
 * element, e.g. a task row whose checkbox and indent should sit on the title's starting side.
 * undefined = no letters (digits, emoji, empty): inherit the page direction.
 */
const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const ANY_LETTER = /\p{L}/u;

export function textDirection(text: string | null | undefined): "rtl" | "ltr" | undefined {
  for (const char of text ?? "") {
    if (RTL_LETTER.test(char)) return "rtl";
    if (ANY_LETTER.test(char)) return "ltr";
  }
  return undefined;
}
