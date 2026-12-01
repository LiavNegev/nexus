import type { FoodUnit } from "@panel/db/schema";

// Common foods with typical values, so most days can be logged without typing
// numbers. Values are approximate (USDA and common Israeli labels): per 100 g or
// 100 ml, or per one unit for foods counted in pieces.

export interface BuiltinFood {
  key: string;
  he: string;
  en: string;
  emoji: string;
  unit: FoodUnit;
  unitLabel?: { he: string; en: string };
  /** Usual amount offered first. */
  serving: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

const g = (key: string, he: string, en: string, emoji: string, serving: number, calories: number, protein: number, carbs: number, fat: number): BuiltinFood => ({
  key,
  he,
  en,
  emoji,
  unit: "g",
  serving,
  calories,
  protein,
  carbs,
  fat,
});

const ml = (key: string, he: string, en: string, emoji: string, serving: number, calories: number, protein: number, carbs: number, fat: number): BuiltinFood => ({
  ...g(key, he, en, emoji, serving, calories, protein, carbs, fat),
  unit: "ml",
});

const unit = (
  key: string,
  he: string,
  en: string,
  emoji: string,
  label: { he: string; en: string },
  calories: number,
  protein: number,
  carbs: number,
  fat: number,
): BuiltinFood => ({ ...g(key, he, en, emoji, 1, calories, protein, carbs, fat), unit: "unit", unitLabel: label });

export const BUILTIN_FOODS: readonly BuiltinFood[] = [
  // Protein
  unit("egg", "ביצה", "Egg", "🥚", { he: "ביצה", en: "egg" }, 72, 6.3, 0.4, 4.8),
  g("chicken-breast", "חזה עוף מבושל", "Chicken breast, cooked", "🍗", 150, 165, 31, 0, 3.6),
  g("schnitzel", "שניצל עוף", "Chicken schnitzel", "🍗", 150, 270, 22, 12, 15),
  g("turkey-deli", "פסטרמה הודו", "Turkey breast deli", "🥪", 50, 104, 17, 3, 2),
  g("ground-beef", "בשר בקר טחון, מבושל", "Ground beef, cooked", "🥩", 150, 250, 26, 0, 15),
  g("salmon", "סלמון אפוי", "Salmon, baked", "🐟", 150, 206, 22, 0, 13),
  g("tuna", "טונה במים", "Tuna in water", "🐟", 80, 116, 26, 0, 1),
  g("tofu", "טופו", "Tofu, firm", "🧈", 100, 144, 17, 3, 9),
  unit("protein-powder", "אבקת חלבון", "Protein powder", "🥤", { he: "מנה (30 גרם)", en: "scoop (30 g)" }, 120, 24, 3, 1.5),
  // Dairy
  g("cottage", "קוטג' 5%", "Cottage cheese 5%", "🧀", 125, 95, 11, 1.5, 5),
  g("white-cheese", "גבינה לבנה 5%", "Soft white cheese 5%", "🧀", 50, 96, 9, 3.5, 5),
  g("yellow-cheese", "גבינה צהובה 28%", "Yellow cheese 28%", "🧀", 30, 350, 26, 0, 28),
  g("yogurt", "יוגורט 3%", "Plain yogurt 3%", "🥛", 200, 63, 3.5, 4.7, 3),
  g("greek-yogurt", "יוגורט יווני 0%", "Greek yogurt 0%", "🥛", 150, 59, 10, 3.6, 0.4),
  ml("milk", "חלב 3%", "Milk 3%", "🥛", 200, 60, 3.3, 4.7, 3),
  // Grains and starches
  unit("bread-whole", "לחם מלא", "Whole wheat bread", "🍞", { he: "פרוסה", en: "slice" }, 75, 3.6, 13, 1),
  unit("bread-white", "לחם לבן", "White bread", "🍞", { he: "פרוסה", en: "slice" }, 80, 2.7, 15, 1),
  unit("pita", "פיתה", "Pita", "🫓", { he: "פיתה", en: "pita" }, 240, 8, 49, 1),
  g("rice", "אורז לבן מבושל", "White rice, cooked", "🍚", 150, 130, 2.7, 28, 0.3),
  g("pasta", "פסטה מבושלת", "Pasta, cooked", "🍝", 180, 158, 5.8, 31, 0.9),
  g("couscous", "קוסקוס מבושל", "Couscous, cooked", "🍚", 150, 112, 3.8, 23, 0.2),
  g("bulgur", "בורגול מבושל", "Bulgur, cooked", "🍚", 150, 83, 3.1, 19, 0.2),
  g("quinoa", "קינואה מבושלת", "Quinoa, cooked", "🍚", 150, 120, 4.4, 21, 1.9),
  g("oats", "שיבולת שועל", "Rolled oats", "🥣", 40, 389, 17, 66, 7),
  g("granola", "גרנולה", "Granola", "🥣", 50, 471, 10, 64, 20),
  g("potato", "תפוח אדמה אפוי", "Potato, baked", "🥔", 200, 93, 2.5, 21, 0.1),
  g("sweet-potato", "בטטה אפויה", "Sweet potato, baked", "🍠", 200, 90, 2, 21, 0.2),
  g("corn", "תירס", "Corn", "🌽", 100, 96, 3.4, 21, 1.5),
  unit("pizza", "פיצה", "Pizza", "🍕", { he: "משולש", en: "slice" }, 285, 12, 36, 10),
  // Legumes and spreads
  g("hummus", "חומוס (ממרח)", "Hummus", "🫘", 60, 260, 7, 13, 20),
  g("tahini", "טחינה גולמית", "Raw tahini", "🥣", 20, 600, 17, 21, 54),
  g("chickpeas", "גרגרי חומוס מבושלים", "Chickpeas, cooked", "🫘", 100, 164, 8.9, 27, 2.6),
  g("lentils", "עדשים מבושלות", "Lentils, cooked", "🫘", 150, 116, 9, 20, 0.4),
  unit("falafel", "פלאפל", "Falafel", "🧆", { he: "כדור", en: "ball" }, 57, 2.3, 5.4, 3),
  g("peanut-butter", "חמאת בוטנים", "Peanut butter", "🥜", 20, 588, 25, 20, 50),
  // Fruit and vegetables
  unit("banana", "בננה", "Banana", "🍌", { he: "בננה", en: "banana" }, 105, 1.3, 27, 0.4),
  unit("apple", "תפוח", "Apple", "🍎", { he: "תפוח", en: "apple" }, 95, 0.5, 25, 0.3),
  unit("orange", "תפוז", "Orange", "🍊", { he: "תפוז", en: "orange" }, 62, 1.2, 15, 0.2),
  unit("date", "תמר מג'הול", "Medjool date", "🌴", { he: "תמר", en: "date" }, 66, 0.4, 18, 0),
  g("grapes", "ענבים", "Grapes", "🍇", 150, 69, 0.7, 18, 0.2),
  g("watermelon", "אבטיח", "Watermelon", "🍉", 300, 30, 0.6, 7.6, 0.2),
  g("avocado", "אבוקדו", "Avocado", "🥑", 70, 160, 2, 9, 15),
  g("tomato", "עגבנייה", "Tomato", "🍅", 120, 18, 0.9, 3.9, 0.2),
  g("cucumber", "מלפפון", "Cucumber", "🥒", 120, 15, 0.7, 3.6, 0.1),
  g("vegetables", "סלט ירקות (בלי רוטב)", "Vegetable salad, no dressing", "🥗", 200, 25, 1, 5, 0.2),
  // Nuts, fats and sweets
  g("almonds", "שקדים", "Almonds", "🌰", 30, 579, 21, 22, 50),
  g("walnuts", "אגוזי מלך", "Walnuts", "🌰", 30, 654, 15, 14, 65),
  unit("olive-oil", "שמן זית", "Olive oil", "🫒", { he: "כף", en: "tbsp" }, 119, 0, 0, 13.5),
  unit("honey", "דבש", "Honey", "🍯", { he: "כפית", en: "tsp" }, 21, 0, 5.8, 0),
  unit("sugar", "סוכר", "Sugar", "🍬", { he: "כפית", en: "tsp" }, 16, 0, 4, 0),
  g("chocolate", "שוקולד חלב", "Milk chocolate", "🍫", 25, 535, 7.7, 59, 30),
  g("bamba", "במבה", "Bamba", "🥜", 25, 540, 15, 41, 34),
  // Drinks
  ml("orange-juice", "מיץ תפוזים", "Orange juice", "🧃", 250, 45, 0.7, 10, 0.2),
  ml("cola", "קולה", "Cola", "🥤", 330, 42, 0, 10.6, 0),
  ml("beer", "בירה", "Beer", "🍺", 330, 43, 0.5, 3.6, 0),
  ml("wine", "יין אדום", "Red wine", "🍷", 150, 85, 0.1, 2.6, 0),
];

const BY_KEY = new Map(BUILTIN_FOODS.map((food) => [food.key, food]));

export function getBuiltinFood(key: string): BuiltinFood | undefined {
  return BY_KEY.get(key);
}
