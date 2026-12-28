package io.github.liavnegev.nexus.m2

import io.github.liavnegev.nexus.data.repo.*
import io.github.liavnegev.nexus.ui.modules.nutrition.*
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The first four mirror packages/core/src/nutrition-units.test.ts. */
class NutritionUnitsTest {
    private fun close(expected: Double, actual: Double) = assertTrue(kotlin.math.abs(expected - actual) < 1e-6, "expected $expected, got $actual")

    @Test fun convertsBetweenMgGAndKg() {
        assertEquals(1500.0, convertAmount(1.5, "kg", "g"))
        assertEquals(1.5, convertAmount(1500.0, "g", "kg"))
        assertEquals(0.25, convertAmount(250.0, "mg", "g"))
        assertEquals(300000.0, convertAmount(0.3, "kg", "mg"))
    }

    @Test fun convertsUnitsAndWeightOnlyWhenOneUnitHasAWeight() {
        assertEquals(60.0, convertAmount(2.0, "slice", "g", 30.0))
        assertEquals(2.0, convertAmount(0.06, "kg", "slice", 30.0))
        assertNull(convertAmount(2.0, "unit", "g"))
        assertNull(convertAmount(2.0, "unit", "g", 0.0))
        assertEquals(2.0, convertAmount(2.0, "unit", "serving"))
    }

    @Test fun storesMgAndKgAsGramsAndSlicesAsUnits() {
        assertEquals(StoredAmount(1500.0, "g", null), storedAmount(1.5, "kg"))
        assertEquals(StoredAmount(2.0, "unit", "slice"), storedAmount(2.0, "slice"))
    }

    @Test fun turnsPerUnitValuesIntoPer100AndBack() {
        val slice = Nutrients(75.0, 3.0, 15.0, 0.9)
        val per100 = perInUnit(slice, "unit", 30.0, "g")!!
        close(250.0, per100.calories)
        close(75.0, perInUnit(per100, "g", 30.0, "unit")!!.calories)
        assertNull(perInUnit(slice, "unit", null, "g"))
        assertNull(perInUnit(slice, "g", 30.0, "ml"))
    }

    @Test fun barcodesKeepDigitsPadUpcARefuseTheRest() {
        assertEquals("7290004131074", cleanBarcode("7290004131074"))
        assertEquals("0012345678905", cleanBarcode("012345678905"))
        assertNull(cleanBarcode("12345"))
        assertNull(cleanBarcode("https://x"))
    }

    @Test fun filterFoldsLikeTheServerSearch() {
        assertEquals(foldForSearch("קוטג'"), foldForSearch("קוטג"))
        assertEquals("צדר", foldForSearch("צ׳דר"))
        assertEquals(foldForSearch("עגבנייה"), foldForSearch("עגבניה"))
        assertEquals("ben jerrys", foldForSearch("Ben & Jerry’s"))
        assertTrue(matchesFilter("צהובה גבינה", listOf("גבינה צהובה 28%", "Yellow cheese")))
        assertTrue(matchesFilter("yellow", listOf("גבינה צהובה 28%", "Yellow cheese")))
        assertTrue(!matchesFilter("milk", listOf("גבינה צהובה 28%", null)))
        assertTrue(matchesFilter(" ", listOf("x")))
    }

    @Test fun smallAmountsNeverShowAsZero() {
        assertEquals("0.25", plainNumber(0.25))
        assertEquals("0.004", plainNumber(0.004))
        assertEquals("0.00012", plainNumber(0.00012))
        assertEquals("0.000001", inputNumber(0.000001, "kg"))
        assertEquals("300000", inputNumber(300000.0, "mg"))
        assertEquals("3.333", inputNumber(10.0 / 3))
        assertEquals("1.2345", inputNumber(1.2345, "kg"))
        assertEquals("0.3", inputNumber(0.1 + 0.2))
        assertEquals("1", plainNumber(0.999))
        // Under a gram an amount opens in milligrams.
        val input = inputFor(0.25, "g", WEIGHT_OPTIONS)
        assertEquals("250" to "mg", input.text to input.option.unit)
        assertEquals(0.25, input.stored!!.amount)
    }

    @Test fun typedNumbersTakeACommaAndNothingOdd() {
        assertEquals(1.5, parseNum(" 1,5 "))
        assertEquals(0.5, parseNum(".5"))
        for (bad in listOf("", ".", "NaN", "1e5", "-3", "Infinity", "1.2.3")) assertNull(parseNum(bad), bad)
    }

    @Test fun switchingTheUnitConvertsTheTypedNumberAndComesBackExactly() {
        val (g, _, kg) = WEIGHT_OPTIONS
        assertEquals("1500", AmountInput("1.5", kg).switchTo(g).text)
        val slice = UnitOption("slice", grams = 30.0)
        val slices = AmountInput("100", g).switchTo(slice)
        assertEquals("3.333", slices.text)
        assertEquals("100", slices.switchTo(g).text)
        // Not known: the number stays.
        assertEquals("2", AmountInput("2", UnitOption("unit")).switchTo(g).text)
        // Another serving of the same food keeps the count.
        assertEquals("2", AmountInput("2", slice).switchTo(UnitOption("unit", "cup", 240.0, "cup")).text)
        // Typing again forgets the hidden exact number.
        assertEquals(3.3, slices.typed("3.3").value)
        assertNull(AmountInput("", g).value)
        assertNull(AmountInput("101", kg).value) // over the server's 100,000 g
        assertEquals("", AmountInput("", kg).switchTo(g).text)
    }

    @Test fun offersOnlyUnitsThatCanBeComputed() {
        assertEquals(listOf("g", "mg", "kg"), unitOptions("g", null, null, null).map { it.unit })
        assertEquals(listOf("g", "mg", "kg", "slice"), unitOptions("g", "slice", null, 30.0).map { it.unit })
        assertEquals(listOf("serving"), unitOptions("unit", "serving", null, null).map { it.unit })
        assertEquals(listOf("unit", "g", "mg", "kg"), unitOptions("unit", null, "cup", 240.0).map { it.unit })
        assertEquals(listOf("ml", "unit"), unitOptions("ml", null, null, 330.0).map { it.unit })
        assertEquals("cup", unitOptions("unit", "unit", "cup", null).single().label)
        assertNull(customLabel("slice", "פרוסה"))
    }

    @Test fun amountFollowsTheFormsUnits() {
        val typed = AmountInput("150", UnitOption("g"))
        assertEquals("1" to "slice", typed.fit(unitOptions("unit", "slice", null, null)).let { it.text to it.option.unit })
        assertEquals("150" to "g", typed.fit(unitOptions("unit", "slice", null, 30.0)).let { it.text to it.option.unit })
        assertEquals("2" to "serving", AmountInput("2", UnitOption("slice")).fit(unitOptions("unit", "serving", null, null)).let { it.text to it.option.unit })
        assertEquals("100" to "ml", AmountInput("2", UnitOption("slice")).fit(unitOptions("ml", null, null, null)).let { it.text to it.option.unit })
    }

    // --- picks ---

    private val bread = BaseFood(
        id = "b1", slug = "bread", nameHe = "לחם", nameEn = "Bread", per100 = Nutrients(250.0, 9.0, 48.0, 3.0),
        servings = listOf(Serving("slice", "פרוסה", "slice", 30.0), Serving("thick", "פרוסה עבה", "thick slice", 45.0)),
    )

    @Test fun baseFoodLogsByServingOrAnyWeight() {
        val pick = basePick(bread, "en")
        assertEquals(listOf("slice", "thick slice", null, null, null), pick.options.map { it.label })
        assertEquals(75.0, pick.totals(pick.start)!!.calories)
        val e = pick.entry(AmountInput("2", pick.options[1]), "2026-12-24", "lunch")!!
        assertEquals(listOf<Any?>("unit", 2.0, "thick", "serving", "b1", "thick slice"), listOf(e.unit, e.amount, e.servingKey, e.mode, e.baseFoodId, e.unitLabel))
        val kg = pick.entry(AmountInput("0.06", pick.options.last()), "2026-12-24", "lunch")!!
        assertEquals(listOf<Any?>("g", 60.0, null, "weight"), listOf(kg.unit, kg.amount, kg.servingKey, kg.mode))
        assertEquals(150.0, pick.totals(AmountInput("0.06", pick.options.last()))!!.calories)
    }

    @Test fun ownFoodWithoutAWeightIsLoggedByUnits() {
        val food = NutritionFood("f1", "Bar", unit = "unit", unitKind = "serving", serving = 1.0, calories = 200.0)
        val pick = ownPick(food)
        assertEquals(1, pick.options.size)
        assertEquals(400.0, pick.totals(AmountInput("2", pick.options[0]))!!.calories)
        val weighed = ownPick(food.copy(unitWeight = 50.0))
        val e = weighed.entry(AmountInput("25", weighed.options[1]), "2026-12-24", "snack")!!
        assertEquals(listOf<Any?>("g", 25.0, 400.0, "f1", null), listOf(e.unit, e.amount, e.per.calories, e.foodId, e.unitKind))
    }

    @Test fun recentsOpenTheWayTheyWereLogged() {
        val base = recentPick(RecentFood("לחם", unit = "unit", lastAmount = 2.0, baseFoodId = "b1", servingKey = "thick", base = bread), emptyList(), "en", "r0")
        assertEquals("2" to "thick", base.start.let { it.text to it.option.servingKey })
        val egg = recentPick(RecentFood("ביצה", unit = "unit", unitLabel = "ביצה", builtinKey = "egg", lastAmount = 2.0, calories = 1.0), emptyList(), "en", "r1")
        assertEquals(72.0, egg.per.calories) // the built-in food's own value
        assertEquals("egg", egg.options.single().label)
        assertEquals("egg", egg.entry(egg.start, "d", "lunch")!!.builtinKey)
        assertTrue(!egg.isFree)
        // An older server sends no `base`: the row still logs with its own numbers.
        val old = recentPick(RecentFood("Bread", unit = "g", lastAmount = 60.0, baseFoodId = "b1", calories = 250.0), emptyList(), "en", "r2")
        assertEquals(150.0, old.totals(old.start)!!.calories)
    }

    @Test fun recentFoodWhoseSavedUnitChangedKeepsItsValues() {
        val food = NutritionFood("f1", "Scoop", unit = "unit", unitLabel = "scoop", serving = 1.0, calories = 127.0)
        val recent = RecentFood("Scoop", unit = "g", foodId = "f1", lastAmount = 33.0, calories = 386.0)
        val pick = recentPick(recent, listOf(food), "en", "r0")
        assertEquals(386.0, pick.per.calories)
        assertEquals("f1", pick.entry(pick.start, "d", "lunch")!!.foodId)
        // In a saved meal the numbers go alone: the server could not convert that food.
        assertNull(pick.mealItem(pick.start)!!.foodId)
        assertEquals(386.0, pick.mealItem(pick.start)!!.per!!.calories)
        // With a weight per scoop, today's values fit grams too.
        val now = recentPick(recent, listOf(food.copy(unitWeight = 33.0)), "en", "r0")
        assertEquals(127.0, now.totals(now.start)!!.calories)
    }

    @Test fun manualFoodBeingSavedKeepsTheUnitOfItsValues() {
        val pick = freePick("manual", "Toast", null, Nutrients(75.0), "unit", 1.0, unitKind = "slice", unitWeight = 30.0)
        val input = AmountInput("60", UnitOption("g"))
        val saved = pick.entry(input, "d", "lunch", saveFood = true)!!
        assertEquals(listOf<Any?>("unit", 2.0, "slice", 30.0, 75.0), listOf(saved.unit, saved.amount, saved.unitKind, saved.unitWeight, saved.per.calories))
        val once = pick.entry(input, "d", "lunch")!!
        assertEquals("g" to 60.0, once.unit to once.amount)
        close(250.0, once.per.calories)
    }

    @Test fun mealItemsReopenWithTheSameTotals() {
        val item = MealItem(name = "לחם", names = Bilingual("לחם", "Bread"), baseFoodId = "b1", amount = 2.0, unit = "unit", servingKey = "slice", servingGrams = 30.0, unitLabels = Bilingual("פרוסה", "slice"), calories = 150.0, protein = 5.4)
        val (pick, input) = itemPick(item, emptyList(), "en", "i0")
        assertEquals("Bread", pick.name)
        assertEquals(150.0, pick.totals(input)!!.calories)
        assertEquals("60", input.switchTo(pick.options.first { it.unit == "g" }).text)
        val d = pick.mealItem(input)!!
        assertEquals(listOf<Any?>("b1", "slice", 2.0, "unit", null), listOf(d.baseFoodId, d.servingKey, d.amount, d.unit, d.per))
        // A food deleted since: the numbers alone.
        val gone = itemPick(MealItem(name = "Soup", foodId = "gone", amount = 200.0, unit = "g", calories = 100.0), emptyList(), "en", "i1")
        assertEquals(50.0, gone.first.mealItem(gone.second)!!.per!!.calories)
        val facts = mealFacts(listOf(MealPart(pick.exactTotals(input)!!, gramsOf(input)), MealPart(gone.first.exactTotals(gone.second)!!, gramsOf(gone.second))), 2.0)
        assertEquals(Nutrients(125.0, 2.7), sumNutrients(listOf(facts.perPortion)))
        assertEquals(260.0, facts.totalGrams)
    }

    @Test fun editingAnEntrySendsOnlyWhatChanged() {
        val e = NutritionEntry("e1", "2026-12-24", "lunch", baseFoodId = "b1", name = "לחם", amount = 2.0, unit = "unit", servingKey = "slice", servingGrams = 30.0)
        val before = entryOptions(e, null, null, "en")
        assertEquals(listOf("unit", "g", "mg", "kg"), before.map { it.unit })
        val input = inputFor(e.amount, e.unit, before, e.servingKey)
        assertEquals(EntryChange(), entryChange(e, input))
        assertEquals(EntryChange(3.0), entryChange(e, input.typed("3")))
        assertEquals(EntryChange(60.0, "g"), entryChange(e, input.switchTo(before[1])))
        val full = entryOptions(e, null, bread, "en")
        assertEquals(EntryChange(2.0, "unit", "thick"), entryChange(e, input.switchTo(full[1])))
        assertNull(entryChange(e, input.typed("0")))
        // An amount that is not round stays exactly as stored.
        val odd = e.copy(amount = 10.0 / 3)
        assertEquals(EntryChange(), entryChange(odd, inputFor(odd.amount, odd.unit, before, "slice")))
        // Units of unknown weight cannot become grams.
        assertEquals(listOf("serving"), entryOptions(NutritionEntry("e2", "d", "lunch", name = "Bar", amount = 1.0, unit = "unit", unitKind = "serving"), null, null, "en").map { it.unit })
    }

    @Test fun scansLeadToTheAmountOrANewFood() {
        val hit = stepFor(BarcodeResult("7290004131074", FoodHit.Base(bread), null, false), "en")
        assertEquals("Bread", (hit as FoodStep.Amount).pick.name)
        val draft = stepFor(BarcodeResult("7290004131074", null, BarcodeDraft("קוטג'", "תנובה"), false), "he")
        assertEquals(FoodStep.NewFood("7290004131074", "קוטג' תנובה", false), draft)
        assertEquals(FoodStep.NewFood("7290004131074", "", true), stepFor(BarcodeResult("7290004131074", null, null, true), "he"))
    }

    @Test fun recentMealsAndFavorites() {
        val meal = SavedMeal("sm1", "Shakshuka")
        val day = NutritionDay(
            "d", "d", foods = listOf(NutritionFood("f1", "Bar", unit = "g", favorite = true), NutritionFood("f2", "Soup", unit = "g")),
            recent = listOf(RecentFood("Shakshuka", unit = "unit", savedMealId = "sm1"), RecentFood("Old meal", unit = "unit", savedMealId = "gone", calories = 300.0)),
            favorites = listOf(bread.copy(source = "off")),
        )
        assertEquals(listOf("Bar", "Bread"), favoritePicks(day, "en").map { it.name })
        assertTrue(favoritePicks(day, "en").anyOff())
        val rows = recentPicks(day, listOf(meal), "en")
        assertEquals(meal, rows[0].meal)
        assertEquals(300.0, assertNotNull(rows[1].totals(rows[1].start)).calories)
        assertEquals(listOf("Bar", "Bread", "Shakshuka"), favoritePicks(day, "en", listOf(meal.copy(favorite = true), meal.copy(id = "sm2"))).map { it.name })
    }

    /** Mirrors mealForHour in packages/core/src/nutrition.ts at every edge. */
    @Test fun offersTheMealClosestToTheHour() {
        val expected = List(4) { "snack" } + List(7) { "breakfast" } + List(5) { "lunch" } + List(2) { "snack" } + List(5) { "dinner" } + "snack"
        assertEquals(expected, (0..23).map { mealForHour(it) })
    }

    // --- meals and recipes as one food (ADR-029) ---

    @Test fun mealFactsUseTheFinalWeightElseTheParts() {
        val parts = listOf(MealPart(Nutrients(900.0, 30.0, 150.0, 20.0), 300.0), MealPart(Nutrients(100.0, 0.0, 20.0, 1.0), 100.0))
        val raw = mealFacts(parts, 4.0)
        assertEquals(listOf<Any?>(400.0, 100.0, true, 0), listOf(raw.totalGrams, raw.portionGrams, raw.weightFromParts, raw.partsWithoutWeight))
        assertEquals(250.0 to 250.0, raw.per100!!.calories to raw.perPortion.calories)
        val cooked = mealFacts(parts, 4.0, 1000.0)
        assertEquals(listOf<Any?>(100.0, 250.0, false), listOf(cooked.per100!!.calories, cooked.portionGrams, cooked.weightFromParts))
        assertTrue(!cooked.implausibleWeight)
        assertTrue(mealFacts(parts, 4.0, 100.0).implausibleWeight) // 80 typed for 800
        val unknown = parts + MealPart(Nutrients(20.0), null)
        mealFacts(unknown, 4.0).let { assertNull(it.per100); assertNull(it.totalGrams); assertEquals(1, it.partsWithoutWeight); assertEquals(1020.0, it.totals.calories) }
        assertEquals(102.0, mealFacts(unknown, 4.0, 1000.0).per100!!.calories)
        assertNull(mealFacts(emptyList(), 0.0).per100)
    }

    private val soup = SavedMeal(
        "sm1", "Soup", portions = 4.0, kind = "recipe", totals = Nutrients(1099.0), exactTotals = Nutrients(1098.8, 76.0, 187.0, 3.0),
        totalGrams = 1200.0, portionGrams = 300.0, per100 = Nutrients(1098.8 / 12, 76.0 / 12, 187.0 / 12, 0.25), finalWeight = 1200.0,
    )

    @Test fun aMealIsLoggedByPortionsOrGrams() {
        val pick = hitPick(FoodHit.Meal(soup), "en")
        assertEquals(listOf("serving", "g", "mg", "kg"), pick.options.map { it.unit })
        assertEquals("1" to "serving", pick.start.text to pick.start.option.unit)
        close(274.7, pick.exactTotals(pick.start)!!.calories)
        close(1098.8, pick.exactTotals(AmountInput.of(4.0, pick.options[0]))!!.calories)
        val grams = AmountInput("150", pick.options[1])
        close(1098.8 / 8, pick.exactTotals(grams)!!.calories)
        assertEquals("300", pick.start.switchTo(pick.options[1]).text)
        assertTrue(!pick.isFree)
        assertNull(pick.totals(AmountInput("1001", pick.options[0]))) // more portions than the server takes
        // Without a weight, or from a server that cannot log grams: portions only.
        assertEquals(listOf("serving"), mealPick(soup.copy(per100 = null)).options.map { it.unit })
        assertEquals(StoredAmount(soup.portions, "unit", "serving"), mealPick(soup).wholeMeal!!.stored)
        assertEquals(275.0, mealPick(SavedMeal("sm2", "Old", portions = 4.0, totals = Nutrients(1099.0), portionGrams = 300.0)).let { it.totals(it.start) }!!.calories)
    }

    @Test fun recentMealsOpenTheWayTheyWereLogged() {
        fun recent(unit: String, amount: Double, meal: SavedMeal) =
            recentPicks(NutritionDay("d", "d", recent = listOf(RecentFood("Soup", unit = unit, lastAmount = amount, savedMealId = "sm1"))), listOf(meal), "en").single().start.let { it.text to it.option.unit }
        assertEquals("250" to "g", recent("g", 250.0, soup))
        assertEquals("2" to "serving", recent("unit", 2.0, soup))
        assertEquals("1" to "serving", recent("g", 250.0, soup.copy(per100 = null)))
    }

    @Test fun aMealEntryCanBeSwitchedBetweenGramsAndServings() {
        val e = NutritionEntry("e1", "d", "lunch", name = "Soup", amount = 150.0, unit = "g", servingGrams = 300.0, savedMealId = "sm1", calories = 137.35)
        val pick = entryPick(e, null, null, "en")
        assertEquals(listOf("g", "mg", "kg", "serving"), pick.options.map { it.unit })
        assertEquals(137.0, pick.totals(pick.start)!!.calories)
        val servings = pick.start.switchTo(pick.options.last())
        assertEquals("0.5", servings.text)
        close(137.35, pick.exactTotals(servings)!!.calories)
        assertEquals(EntryChange(0.5, "unit"), entryChange(e, servings))
    }

    @Test fun anEntryPreviewsAnotherServingByItsWeight() {
        val e = NutritionEntry("e1", "d", "lunch", baseFoodId = "b1", name = "לחם", amount = 2.0, unit = "unit", servingKey = "slice", servingGrams = 30.0, calories = 150.0)
        val pick = entryPick(e, null, bread, "en")
        assertEquals(150.0, pick.totals(pick.start)!!.calories)
        close(225.0, pick.exactTotals(pick.start.switchTo(pick.options.first { it.servingKey == "thick" }))!!.calories)
        close(250.0, pick.exactTotals(AmountInput("100", pick.options.first { it.unit == "g" }))!!.calories)
        // Logged in grams, changed to a serving.
        val grams = entryPick(e.copy(unit = "g", amount = 60.0, servingKey = null, servingGrams = null), null, bread, "en")
        close(112.5, grams.exactTotals(AmountInput("1", grams.options.first { it.servingKey == "thick" }))!!.calories)
    }

    @Test fun aNewTypedIngredientWithAKnownWeightIsSentInGrams() {
        val onion = freePick("manual", "Onion", null, Nutrients(44.0), "unit", 1.0, unitKind = "unit", unitWeight = 110.0)
        val sent = onion.mealItem(AmountInput("2", onion.options.first()))!!
        assertEquals(listOf<Any?>("g", 220.0, null, null), listOf(sent.unit, sent.amount, sent.unitKind, sent.unitLabel))
        close(40.0, sent.per!!.calories)
        // The server knows the weight of one it has, so that stays in units.
        assertEquals("unit" to 2.0, onion.mealItem(AmountInput("2", onion.options.first()), saved = true)!!.let { it.unit to it.amount })
        val cube = freePick("manual", "Cube", null, Nutrients(20.0), "unit", 1.0)
        assertEquals("unit", cube.mealItem(cube.start)!!.unit)
        assertNull(gramsOf(cube.start))
    }

    // --- plus and minus ---

    @Test fun plusAndMinusNeverReachZero() {
        val g = UnitOption("g")
        assertEquals(listOf(10.0, 25.0, 50.0, 100.0), amountSteps(g))
        assertEquals("150", AmountInput("100", g).stepped(50.0)!!.text)
        assertEquals("50", AmountInput("100", g).stepped(-50.0)!!.text)
        assertNull(AmountInput("100", g).stepped(-100.0))
        assertNull(AmountInput("30", g).stepped(-50.0))
        assertEquals("25", AmountInput("", g).stepped(25.0)!!.text) // empty counts as 0
        assertNull(AmountInput("", g).stepped(-25.0))
        assertNull(AmountInput("100000", g).stepped(10.0))
        // No floating point dust: 0.1 + 0.1 + 0.1 kg.
        val kg = UnitOption("kg")
        assertEquals(0.3, generateSequence(AmountInput("0.1", kg)) { it.stepped(0.1) }.elementAt(2).value)
        for (o in listOf(g, kg, UnitOption("mg"), UnitOption("ml"), UnitOption("slice"))) assertTrue(defaultStep(o) in amountSteps(o), o.unit)
    }

    // --- values being typed ---

    @Test fun switchingTheBasisConvertsAndComesBackExactly() {
        val food = NutritionFood("f1", "Bread", unit = "g", unitKind = "slice", unitWeight = 30.0, calories = 247.123456789, protein = 100.0 / 11, carbs = 44.0)
        val state = FoodValuesState(food)
        assertEquals(food.per, state.per) // untouched: exactly as they were
        state.switchTo("unit")
        close(74.1370370367, state.per!!.calories)
        assertEquals("74.137", state.values.calories.text)
        assertEquals("slice", state.sentKind)
        state.switchTo("g")
        assertEquals(food.per, state.per)
        // A number typed over per slice is the one converted back; the others are untouched.
        state.switchTo("unit")
        state.values.calories.type("90")
        state.switchTo("g")
        close(300.0, state.per!!.calories)
        assertEquals(food.protein, state.per!!.protein)
        // Another weight in between: what is on screen counts, not what was there before.
        state.switchTo("unit")
        state.weightInput = AmountInput("60", UnitOption("g"))
        state.switchTo("g")
        close(150.0, state.per!!.calories)
    }

    @Test fun switchingAsksForAWeightOnlyWhenThereIsSomethingToConvert() {
        val state = FoodValuesState()
        assertEquals("g", state.unit) // per 100 g unless chosen otherwise
        assertTrue(!state.needsWeight("unit"))
        state.values.calories.type("250")
        assertTrue(state.needsWeight("unit"))
        assertTrue(!state.needsWeight("ml"))
        state.switchTo("ml")
        assertEquals(250.0, state.per!!.calories)
        state.weightInput = AmountInput("1.5", UnitOption("kg"))
        assertEquals(1500.0, state.unitWeight) // read in ml for a drink
        assertTrue(!state.needsWeight("unit"))
        state.switchTo("unit")
        assertEquals(3750.0, state.per!!.calories)
        assertEquals("", state.values.fat.text) // empty stays empty
    }

    @Test fun existingFoodsKeepTheirUnits() {
        val drink = FoodValuesState(NutritionFood("f1", "Drink", unit = "ml", unitWeight = 330.0, calories = 42.0))
        assertEquals(listOf<Any?>("ml", 330.0, null, null), listOf(drink.unit, drink.unitWeight, drink.sentKind, drink.sentLabel))
        val bar = FoodValuesState(NutritionFood("f2", "Bar", unit = "unit", unitKind = "unit", unitLabel = "bar", calories = 180.0))
        assertEquals(listOf<Any?>("unit", "unit", "bar", null), listOf(bar.unit, bar.sentKind, bar.sentLabel, bar.unitWeight))
        // The server keeps a name of its own only per unit, so it is not promised for grams.
        bar.weightInput = AmountInput("40", UnitOption("g"))
        bar.switchTo("g")
        assertNull(bar.sentLabel)
        assertEquals(450.0, bar.per!!.calories)
        bar.switchTo("unit")
        assertEquals("bar", bar.sentLabel)
        val slice = FoodValuesState(NutritionFood("f3", "Toast", unit = "unit", unitKind = "slice", unitLabel = "פרוסה", calories = 75.0))
        assertNull(slice.sentLabel)
        // Too much for 100 g: a wrong weight shows at once.
        slice.weightInput = AmountInput("3", UnitOption("g"))
        slice.switchTo("g")
        assertNull(slice.per)
        assertTrue(slice.values.implausible("g"))
    }

    @Test fun aQuickEntryIsOneUnitWithTheTotals() {
        val values = ValuesState(null)
        assertNull(quickPick("Cake", values))
        values.calories.type("350")
        values.fat.type("12,5")
        assertNull(quickPick(" ", values))
        val pick = quickPick(" Cake ", values)!!
        val e = pick.entry(pick.start, "d", "snack")!!
        assertEquals(listOf<Any?>("Cake", 1.0, "unit", Nutrients(350.0, 0.0, 0.0, 12.5), false, null, null), listOf(e.name, e.amount, e.unit, e.per, e.saveFood, e.foodId, e.unitKind))
        values.protein.type("x")
        assertNull(quickPick("Cake", values))
    }
}
