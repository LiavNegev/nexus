/** English names of the source's 108 household measures (the source has Hebrew only), by code. */
export const MEASURES_EN: Readonly<Record<number, string>> = {
  100: "unit", 101: "very small unit", 102: "small unit", 103: "medium unit", 104: "large unit", 105: "very large unit", 106: "small pouch", 107: "medium pouch",
  200: "cup", 201: "measuring cup", 202: "mug", 203: "soup mug", 204: "wine glass", 205: "cup, cubed", 206: "cup, sliced", 207: "cup, chopped", 208: "cup, mashed", 209: "small wine glass",
  300: "tbsp", 301: "level tbsp", 302: "heaping tbsp", 304: "ice cream scoop", 305: "small ladle", 307: "large ladle", 308: "measuring scoop",
  400: "tsp", 401: "level tsp", 402: "heaping tsp", 500: "slice", 501: "thin slice", 502: "medium slice", 503: "thick slice",
  600: "tub", 601: "very small tub", 602: "small tub", 603: "medium tub", 604: "large tub", 605: "split tub", 700: "grams",
  800: "portion", 801: "small portion", 802: "medium portion", 803: "large portion",
  900: "package", 901: "pack", 902: "bar", 903: "bag", 904: "carton", 905: "single-serve pack", 906: "box", 907: "tube", 908: "jar", 909: "small carton", 910: "large carton", 911: "small package or bag", 912: "large package",
  1001: "small plate", 1002: "medium plate", 1003: "large plate", 1004: "soup plate", 1005: "soup bowl", 1006: "dessert bowl", 1007: "disposable bowl",
  1100: "bottle", 1101: "small bottle", 1102: "medium bottle", 1103: "large bottle", 1104: "can", 1105: "small can", 1106: "large can",
  1201: "stalk", 1202: "strip or stick", 1203: "leaf", 1204: "circle or ball", 1205: "segment", 1206: "triangle", 1207: "square or cube", 1208: "finger", 1209: "roll", 1210: "tablet", 1211: "clove", 1212: "floret",
  1213: "thick stick", 1214: "thin stick", 1215: "head", 1216: "drop", 1217: "cob", 1218: "handful", 1219: "snack", 1220: "mini snack", 1221: "small snack", 1222: "medium snack", 1223: "large snack",
  1224: "bun", 1225: "candy", 1226: "pita", 1227: "homemade pita", 1228: "grapefruit", 1229: "small fillet", 1230: "medium fillet", 1231: "large fillet",
  1232: "small, boneless", 1233: "medium, boneless", 1234: "large, boneless", 1235: "small, whole", 1236: "medium, whole", 1237: "large, whole", 2000: "kilogram",
};

/** English names for the source's foods that have none; flagged as our own translation. */
export const FOODS_EN: Readonly<Record<string, string>> = {
  "10148": "Oat drink, 3.5% fat, Not Milk, Alpro",
};
