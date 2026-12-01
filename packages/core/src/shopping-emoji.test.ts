import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORY_EMOJI, EMOJI_CHOICES, guessCategoryEmoji, guessItemEmoji, isSingleEmoji, normalizeName } from "./shopping-emoji";

describe("normalizeName", () => {
  it("drops niqqud and punctuation and folds final letters", () => {
    expect(normalizeName("עֲגְבָנִיּוֹת!")).toBe("עגבניות");
    expect(normalizeName("לחם  מלא")).toBe("לחמ מלא");
    expect(normalizeName("צ׳יפס")).toBe("ציפס");
    expect(normalizeName("Milk, 3%")).toBe("milk 3");
  });
});

describe("guessCategoryEmoji", () => {
  it("knows every default section, in both languages", () => {
    expect(
      ["ירקות ופירות", "מוצרי חלב וביצים", "בשר ודגים", "לחם ומאפים", "מזווה", "קפואים", "משקאות", "ניקיון", "טיפוח והיגיינה", "אחר"].map(guessCategoryEmoji),
    ).toEqual(["🥬", "🧀", "🥩", "🍞", "🥫", "🧊", "🥤", "🧽", "🧴", "🛒"]);
    expect(
      ["Produce", "Dairy and eggs", "Meat and fish", "Bakery", "Pantry", "Frozen", "Drinks", "Cleaning", "Personal care", "Other"].map(guessCategoryEmoji),
    ).toEqual(["🥬", "🧀", "🥩", "🍞", "🥫", "🧊", "🥤", "🧽", "🧴", "🛒"]);
  });

  it("does not read cereal as fish", () => {
    expect(guessCategoryEmoji("דגני בוקר")).toBe("🥣");
    expect(guessCategoryEmoji("דגים")).toBe("🐟");
  });

  it("needs short keywords to be whole words", () => {
    expect(guessCategoryEmoji("Category")).toBe(DEFAULT_CATEGORY_EMOJI);
    expect(guessCategoryEmoji("פריטים כלליים")).toBe(DEFAULT_CATEGORY_EMOJI);
    expect(guessCategoryEmoji("Pets")).toBe("🐾");
    expect(guessCategoryEmoji("עופות")).toBe("🍗");
    expect(guessCategoryEmoji("בית מרקחת")).toBe("💊");
    expect(guessCategoryEmoji("שתייה")).toBe("🥤");
  });

  it("falls back to a cart", () => {
    expect(guessCategoryEmoji("משהו מוזר")).toBe(DEFAULT_CATEGORY_EMOJI);
  });
});

describe("guessItemEmoji", () => {
  it.each([
    ["חלב", "🥛"],
    ["חלב 3%", "🥛"],
    ["גבינה צהובה", "🧀"],
    ["ביצים", "🥚"],
    ["עגבניות", "🍅"],
    ["העגבניות", "🍅"],
    ["מלפפונים", "🥒"],
    ["תפוחי אדמה", "🥔"],
    ["תפוח", "🍎"],
    ["בננות", "🍌"],
    ["לחמניות", "🍞"],
    ["פיתות", "🫓"],
    ["חזה עוף", "🍗"],
    ["נייר טואלט", "🧻"],
    ["צ׳יפס", "🍟"],
    ["eggs", "🥚"],
    ["Tomatoes", "🍅"],
    ["cherries", "🍒"],
    ["olive oil", "🫒"],
  ])("%s → %s", (name, emoji) => {
    expect(guessItemEmoji(name)).toBe(emoji);
  });

  it("prefers the longer phrase", () => {
    expect(guessItemEmoji("שוקולד חלב")).toBe("🍫");
    expect(guessItemEmoji("חלב קוקוס")).toBe("🥥");
    expect(guessItemEmoji("פלפל חריף")).toBe("🌶️");
    expect(guessItemEmoji("פלפל")).toBe("🫑");
  });

  it("matches whole words only", () => {
    // "שום" (garlic) must not match inside "שומשום", nor "תה" (tea) inside another word.
    expect(guessItemEmoji("שומשום")).toBeNull();
    expect(guessItemEmoji("מתה")).toBeNull();
  });

  it("returns null for unknown items", () => {
    expect(guessItemEmoji("משהו")).toBeNull();
    expect(guessItemEmoji("")).toBeNull();
  });
});

describe("isSingleEmoji", () => {
  it("accepts one emoji, including sequences", () => {
    expect(isSingleEmoji("🧀")).toBe(true);
    expect(isSingleEmoji("🌶️")).toBe(true);
    expect(isSingleEmoji("👍🏽")).toBe(true);
    expect(isSingleEmoji("👨‍👩‍👧")).toBe(true);
    expect(isSingleEmoji("🇮🇱")).toBe(true);
    expect(isSingleEmoji("1️⃣")).toBe(true);
  });

  it("rejects text, several emojis and empty input", () => {
    expect(isSingleEmoji("")).toBe(false);
    expect(isSingleEmoji("a")).toBe(false);
    expect(isSingleEmoji("🧀🥛")).toBe(false);
    expect(isSingleEmoji("🧀 cheese")).toBe(false);
  });

  it("accepts every picker choice", () => {
    expect(EMOJI_CHOICES.every(isSingleEmoji)).toBe(true);
    expect(new Set(EMOJI_CHOICES).size).toBe(EMOJI_CHOICES.length);
  });
});
