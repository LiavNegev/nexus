// Emojis for the shopping list: a guess for each store section and each item,
// from its name, in Hebrew and English. A user-chosen emoji always wins; these
// are only the automatic defaults. Kept to Emoji 13 or older, which every
// Windows 10, Android and Linux font of the last years can draw.

/**
 * Store sections: the first rule with a keyword at the start of a word wins
 * (so "היגיינה" does not hit "יין", wine). Keywords may be word beginnings.
 */
const CATEGORY_RULES: [emoji: string, keywords: string[]][] = [
  ["🧀", ["חלב", "גבינ", "dairy", "milk", "cheese"]],
  ["🥩", ["בשר", "קצבי", "meat", "butcher"]],
  ["🍗", ["עוף", "עופות", "poultry", "chicken"]],
  // Before fish: "דגני בוקר" (cereal) contains "דג".
  ["🥣", ["דגני", "בוקר", "cereal", "breakfast"]],
  ["🐟", ["דג", "fish", "seafood"]],
  ["🥬", ["ירק", "פירות", "פרי", "produce", "vegetable", "fruit", "greengrocer"]],
  ["🍞", ["לחם", "מאפ", "מאפי", "bakery", "bread", "pastr"]],
  ["🧊", ["קפוא", "frozen", "freezer"]],
  ["🍷", ["אלכוהול", "יין", "alcohol", "wine", "liquor", "beer"]],
  ["🥤", ["משקא", "שתיה", "שתייה", "drink", "beverage"]],
  ["☕", ["קפה", "תה", "coffee", "tea"]],
  ["🍫", ["חטיפ", "ממתק", "מתוק", "snack", "sweet", "cand"]],
  ["🧂", ["תבלינ", "spice", "seasoning"]],
  ["🥫", ["מזווה", "שימור", "יבש", "pantry", "canned", "dry goods", "grocer"]],
  ["🧽", ["ניקיון", "נקיון", "כביסה", "clean", "laundry", "household"]],
  ["🧻", ["נייר", "paper"]],
  ["🧴", ["טיפוח", "היגיינ", "קוסמטי", "personal care", "hygiene", "toiletr", "cosmetic", "beauty"]],
  ["💊", ["פארם", "מרקחת", "תרופ", "בריאות", "pharm", "medic", "health"]],
  ["🍼", ["תינוק", "תינוקות", "baby", "infant"]],
  ["🐾", ["חיות", "חיית", "כלב", "חתול", "pet", "dog", "cat"]],
  ["🏠", ["בית", "home"]],
  ["🛒", ["אחר", "שונות", "other", "misc"]],
];

/** What a section shows when nothing in its name is recognized. */
export const DEFAULT_CATEGORY_EMOJI = "🛒";

/**
 * Items: dictionary words (singular is enough, plurals and the prefixes ה/ו/ב/ל
 * are handled when matching). Multi-word entries beat single words, so
 * "שוקולד חלב" is chocolate, not milk.
 */
const ITEM_WORDS: [emoji: string, words: string[]][] = [
  // dairy and eggs
  ["🥛", ["חלב", "חלב סויה", "חלב שקדים", "חלב שיבולת שועל", "משקה סויה", "משקה שקדים", "שוקו", "milk", "soy milk", "almond milk", "oat milk"]],
  ["🧀", ["גבינה", "גבינה צהובה", "גבינה לבנה", "קוטג", "צפתית", "בולגרית", "פטה", "מוצרלה", "פרמזן", "לאבנה", "ריקוטה", "cheese", "cottage", "feta", "mozzarella", "parmesan"]],
  ["🥚", ["ביצה", "ביצים", "egg"]],
  ["🧈", ["חמאה", "מרגרינה", "butter", "margarine"]],
  ["🍦", ["גלידה", "ארטיק", "ice cream", "popsicle"]],
  ["🥣", ["יוגורט", "מעדן", "דנונה", "שמנת", "שמנת חמוצה", "פודינג", "yogurt", "yoghurt", "cream", "sour cream", "pudding", "דגני בוקר", "קורנפלקס", "גרנולה", "cereal", "cornflakes", "granola", "oatmeal", "שיבולת שועל"]],
  // bread and bakery
  ["🍞", ["לחם", "לחם אחיד", "לחם מלא", "לחמניה", "טוסט", "bread", "bread roll", "toast"]],
  ["🥖", ["באגט", "חלה", "baguette", "challah"]],
  ["🥐", ["קרואסון", "מאפה", "בורקס", "croissant", "pastry"]],
  ["🥯", ["בייגל", "bagel"]],
  ["🫓", ["פיתה", "לאפה", "טורטיה", "מצה", "pita", "lafa", "tortilla", "wrap", "matzah"]],
  ["🧁", ["מאפין", "muffin", "cupcake"]],
  ["🍰", ["עוגה", "cake"]],
  ["🍪", ["עוגיה", "ביסקוויט", "cookie", "biscuit"]],
  ["🥨", ["בייגלה", "pretzel"]],
  // produce
  ["🍎", ["תפוח", "תפוח עץ", "apple"]],
  ["🍐", ["אגס", "pear"]],
  ["🍊", ["תפוז", "קלמנטינה", "מנדרינה", "אשכולית", "orange", "clementine", "tangerine", "grapefruit"]],
  ["🍋", ["לימון", "ליים", "lemon", "lime"]],
  ["🍌", ["בננה", "banana"]],
  ["🍉", ["אבטיח", "watermelon"]],
  ["🍈", ["מלון", "melon"]],
  ["🍇", ["ענב", "ענבים", "grape"]],
  ["🍓", ["תות", "תות שדה", "strawberry"]],
  ["🍒", ["דובדבן", "cherry"]],
  ["🍑", ["אפרסק", "נקטרינה", "peach", "nectarine"]],
  ["🥭", ["מנגו", "mango"]],
  ["🍍", ["אננס", "pineapple"]],
  ["🥥", ["קוקוס", "חלב קוקוס", "coconut", "coconut milk"]],
  ["🥝", ["קיווי", "kiwi"]],
  ["🍅", ["עגבניה", "עגבניית שרי", "עגבניות שרי", "רסק עגבניות", "tomato", "cherry tomato"]],
  ["🍆", ["חציל", "eggplant", "aubergine"]],
  ["🥑", ["אבוקדו", "avocado"]],
  ["🥦", ["ברוקולי", "כרובית", "broccoli", "cauliflower"]],
  ["🥬", ["חסה", "כרוב", "תרד", "עלי", "פטרוזיליה", "כוסברה", "שמיר", "נענע", "lettuce", "cabbage", "spinach", "parsley", "cilantro", "coriander", "dill", "mint", "kale"]],
  ["🥒", ["מלפפון", "קישוא", "cucumber", "zucchini", "courgette"]],
  ["🌶️", ["פלפל חריף", "צ׳ילי", "chili", "hot pepper"]],
  ["🫑", ["פלפל", "גמבה", "pepper", "bell pepper"]],
  ["🌽", ["תירס", "corn"]],
  ["🥕", ["גזר", "carrot"]],
  ["🧄", ["שום", "garlic"]],
  ["🧅", ["בצל", "בצל ירוק", "onion", "scallion"]],
  ["🥔", ["תפוח אדמה", "תפוחי אדמה", "תפודים", "תפוד", "potato"]],
  ["🍠", ["בטטה", "sweet potato", "yam"]],
  ["🍄", ["פטריה", "פטריות", "mushroom"]],
  ["🥗", ["סלט", "salad"]],
  // meat and fish
  ["🥩", ["בשר", "בשר טחון", "סטייק", "אנטריקוט", "צלי", "שניצל", "קבב", "meat", "beef", "steak", "minced meat", "ground beef"]],
  ["🍗", ["עוף", "חזה עוף", "כרעיים", "שוקיים", "פרגית", "הודו", "chicken", "chicken breast", "turkey", "drumstick"]],
  ["🌭", ["נקניק", "נקניקיה", "נקניקיות", "sausage", "hot dog"]],
  ["🥓", ["פסטרמה", "בייקון", "pastrami", "bacon", "salami"]],
  ["🍔", ["המבורגר", "burger", "hamburger"]],
  ["🐟", ["דג", "סלמון", "טונה", "אמנון", "דניס", "לוקוס", "fish", "salmon", "tuna", "cod"]],
  ["🍤", ["שרימפס", "shrimp", "prawn"]],
  ["🍣", ["סושי", "sushi"]],
  // pantry
  ["🍝", ["פסטה", "ספגטי", "פתיתים", "אטריות", "pasta", "spaghetti", "noodle"]],
  ["🍚", ["אורז", "rice"]],
  ["🌾", ["קמח", "סולת", "קוסקוס", "flour", "semolina", "couscous"]],
  ["🍬", ["סוכר", "ממתק", "סוכריה", "sugar", "candy", "sweets"]],
  ["🧂", ["מלח", "פלפל שחור", "פפריקה", "כמון", "כורכום", "תבלין", "salt", "black pepper", "paprika", "cumin", "turmeric", "spice"]],
  ["🍯", ["דבש", "סילאן", "ריבה", "honey", "jam", "date syrup"]],
  ["🫒", ["זית", "זיתים", "שמן זית", "olive", "olive oil"]],
  ["🌻", ["שמן", "שמן קנולה", "oil", "canola oil", "sunflower oil"]],
  ["🥜", ["בוטן", "בוטנים", "חמאת בוטנים", "peanut", "peanut butter"]],
  ["🌰", ["אגוז", "אגוזים", "שקד", "שקדים", "קשיו", "פיסטוק", "nut", "walnut", "almond", "cashew", "pistachio"]],
  ["🧆", ["חומוס", "פלאפל", "טחינה", "hummus", "falafel", "tahini"]],
  ["🥫", ["שימורים", "קופסת שימורים", "תירס בקופסה", "רסק", "רוטב", "קטשופ", "מיונז", "חרדל", "canned", "tomato paste", "sauce", "ketchup", "mayonnaise", "mustard"]],
  ["🍫", ["שוקולד", "שוקולד חלב", "ממרח שוקולד", "chocolate", "milk chocolate"]],
  ["🍿", ["פופקורן", "popcorn"]],
  ["🍟", ["צ׳יפס", "ביסלי", "במבה", "chips", "crisps", "fries"]],
  ["🥞", ["פנקייק", "pancake"]],
  ["🍕", ["פיצה", "pizza"]],
  // drinks
  ["💧", ["מים", "מים מינרליים", "סודה", "water", "mineral water", "soda water"]],
  ["🥤", ["קולה", "משקה", "שתיה", "ספרייט", "פאנטה", "cola", "coke", "soft drink", "soda"]],
  ["🧃", ["מיץ", "מיץ תפוזים", "פטל", "juice", "orange juice"]],
  ["☕", ["קפה", "נס קפה", "קפסולות", "coffee", "espresso", "capsule"]],
  ["🍵", ["תה", "tea"]],
  ["🍺", ["בירה", "beer"]],
  ["🍷", ["יין", "wine"]],
  // household and cleaning
  ["🧻", ["נייר טואלט", "נייר סופג", "מגבות נייר", "ממחטות", "טישו", "toilet paper", "paper towel", "tissue"]],
  ["🧽", ["ספוג", "סקוץ׳", "נוזל כלים", "סבון כלים", "טבליות למדיח", "sponge", "dish soap", "dishwasher"]],
  ["🧼", ["סבון", "סבון ידיים", "soap", "hand soap"]],
  ["🧺", ["אבקת כביסה", "ג׳ל כביסה", "מרכך כביסה", "כביסה", "laundry", "detergent", "fabric softener"]],
  ["🧴", ["שמפו", "מרכך", "קרם", "דאודורנט", "ג׳ל רחצה", "קרם הגנה", "shampoo", "conditioner", "lotion", "deodorant", "body wash", "sunscreen"]],
  ["🪥", ["מברשת שיניים", "משחת שיניים", "toothbrush", "toothpaste"]],
  ["🪒", ["סכין גילוח", "סכיני גילוח", "קצף גילוח", "razor", "shaving"]],
  ["🧹", ["אקונומיקה", "נוזל רצפה", "מטאטא", "מגב", "bleach", "floor cleaner", "broom", "mop"]],
  ["🗑️", ["שקיות זבל", "שקית זבל", "garbage bag", "trash bag", "bin bag"]],
  ["🔋", ["סוללה", "סוללות", "battery"]],
  ["💡", ["נורה", "נורות", "light bulb", "bulb"]],
  ["🕯️", ["נר", "נרות", "candle"]],
  ["💊", ["תרופה", "ויטמין", "אקמול", "medicine", "vitamin", "painkiller"]],
  ["🩹", ["פלסטר", "תחבושת", "bandage", "band-aid", "plaster"]],
  ["🍼", ["מטרנה", "סימילאק", "בקבוק", "baby formula", "formula", "baby bottle"]],
  ["👶", ["חיתול", "חיתולים", "מגבונים", "diaper", "nappy", "wipes"]],
  ["🐶", ["אוכל לכלב", "אוכל לכלבים", "dog food"]],
  ["🐱", ["אוכל לחתול", "אוכל לחתולים", "חול לחתול", "cat food", "cat litter"]],
];

// ----- normalizing -----

const FINAL_LETTERS: Record<string, string> = { ם: "מ", ן: "נ", ץ: "צ", ף: "פ", ך: "כ" };

/** Lower case, no niqqud, final letters folded, no punctuation. Apostrophes join (צ׳יפס). */
export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "")
    .replace(/[םןץףך]/g, (letter) => FINAL_LETTERS[letter]!)
    .replace(/['"`׳״’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * The forms a single word might take in the dictionary: as written, without one
 * leading ה/ו/ב/ל, without a plural ending (ים/ות, -s/-es), and the singular
 * that ends in ה (עגבניות → עגבניה, ביצים → ביצה).
 */
function wordForms(word: string): Set<string> {
  const forms = new Set([word]);
  const bases = [word];
  if (/^[הובל]/.test(word) && word.length > 3) bases.push(word.slice(1));
  for (const base of bases) {
    forms.add(base);
    const hebrewPlural = /^(.{2,})(ימ|ות)$/.exec(base);
    if (hebrewPlural) {
      forms.add(hebrewPlural[1]!);
      forms.add(`${hebrewPlural[1]}ה`);
      forms.add(`${hebrewPlural[1]}ת`);
    }
    if (/^[a-z]{3,}es$/.test(base)) forms.add(base.slice(0, -2));
    if (/^[a-z]{3,}s$/.test(base)) forms.add(base.slice(0, -1));
    if (/^[a-z]{3,}ies$/.test(base)) forms.add(`${base.slice(0, -3)}y`);
  }
  return forms;
}

interface DictionaryEntry {
  words: string[];
  emoji: string;
}

// Longest phrases first, then longer words, so the most specific entry wins.
const ITEM_DICTIONARY: DictionaryEntry[] = ITEM_WORDS.flatMap(([emoji, phrases]) =>
  phrases.map((phrase) => ({ emoji, words: normalizeName(phrase).split(" ") })),
).sort((a, b) => b.words.length - a.words.length || b.words.join(" ").length - a.words.join(" ").length);

const NORMALIZED_CATEGORY_RULES = CATEGORY_RULES.map(([emoji, keywords]) => ({ emoji, keywords: keywords.map(normalizeName) }));

// ----- guessing -----

/** The emoji for a store section, from its name. Never empty. */
export function guessCategoryEmoji(name: string): string {
  const tokens = normalizeName(name).split(" ").filter(Boolean);
  // The name as written, and with one leading ו/ה/ב/ל dropped from each word ("ומאפים").
  const texts = [` ${tokens.join(" ")}`, ` ${tokens.map((token) => (/^[והבל]/.test(token) && token.length > 3 ? token.slice(1) : token)).join(" ")}`];
  const forms = tokens.map(wordForms);
  // Short keywords must be a whole word (plural and prefixes allowed), so "cat"
  // is not in "category" nor "פרי" in "פריטים". Longer ones may start a word.
  const matches = (keyword: string) =>
    keyword.length <= 3 && !keyword.includes(" ")
      ? forms.some((form) => form.has(keyword))
      : texts.some((text) => text.includes(` ${keyword}`));
  for (const rule of NORMALIZED_CATEGORY_RULES) {
    if (rule.keywords.some(matches)) return rule.emoji;
  }
  return DEFAULT_CATEGORY_EMOJI;
}

/** The emoji for an item, from its name, or null when no dictionary word is in it. */
export function guessItemEmoji(name: string): string | null {
  const tokens = normalizeName(name).split(" ").filter(Boolean);
  if (tokens.length === 0) return null;
  const forms = tokens.map(wordForms);
  for (const entry of ITEM_DICTIONARY) {
    const length = entry.words.length;
    for (let start = 0; start + length <= tokens.length; start++) {
      if (entry.words.every((word, offset) => forms[start + offset]!.has(word))) return entry.emoji;
    }
  }
  return null;
}

// ----- user input -----

// Flags (regional indicator pairs) and keycaps (1️⃣) are emoji too, though not "pictographic".
const EMOJI_LIKE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

/**
 * A user-chosen emoji must be exactly one emoji (one grapheme, so skin tones,
 * ZWJ sequences, flags and keycaps are fine) and nothing else.
 */
export function isSingleEmoji(value: string): boolean {
  if (value.length === 0 || value.length > 16 || !EMOJI_LIKE.test(value)) return false;
  // Browsers without Intl.Segmenter (Firefox before 125) get a loose check;
  // the server, where Node always has it, makes the real decision.
  if (typeof Intl.Segmenter !== "function") return Array.from(value).length <= 8;
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)];
  return graphemes.length === 1;
}

/** A curated set for the picker, all Emoji 13 or older. */
export const EMOJI_CHOICES: readonly string[] = [
  "🛒", "🧀", "🥛", "🥚", "🧈", "🥩", "🍗", "🌭", "🐟", "🍤",
  "🥬", "🥦", "🥕", "🍅", "🥒", "🫑", "🧅", "🥔", "🍎", "🍌",
  "🍊", "🍇", "🍓", "🍉", "🥑", "🍞", "🥖", "🥐", "🫓", "🍰",
  "🍝", "🍚", "🌾", "🥫", "🧂", "🍯", "🥜", "🍫", "🍪", "🍿",
  "🧊", "🍦", "🥤", "🧃", "💧", "☕", "🍵", "🍺", "🍷", "🥣",
  "🧽", "🧼", "🧺", "🧻", "🧴", "🪥", "🧹", "🗑️", "💊", "🩹",
  "🍼", "👶", "🐾", "🐶", "🐱", "🏠", "💡", "🔋", "🕯️", "🎁",
];
