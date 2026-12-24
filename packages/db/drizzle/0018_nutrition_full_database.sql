CREATE TABLE "nutrition_favorites" (
	"user_id" text NOT NULL,
	"base_food_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nutrition_favorites_user_id_base_food_id_pk" PRIMARY KEY("user_id","base_food_id")
);
--> statement-breakpoint
CREATE TABLE "nutrition_meal_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meal_id" uuid NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"food_id" uuid,
	"base_food_id" uuid,
	"name" text NOT NULL,
	"emoji" text,
	"amount" real NOT NULL,
	"unit" text NOT NULL,
	"unit_label" text,
	"unit_kind" text,
	"serving_key" text,
	"serving_grams" real,
	"calories" real NOT NULL,
	"protein" real DEFAULT 0 NOT NULL,
	"carbs" real DEFAULT 0 NOT NULL,
	"fat" real DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nutrition_meals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"emoji" text,
	"portions" real DEFAULT 1 NOT NULL,
	"favorite" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nutrition_measures" (
	"code" integer PRIMARY KEY NOT NULL,
	"name_he" text NOT NULL,
	"name_en" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nutrition_base_food_servings" ADD COLUMN "measure_code" integer;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "source_key" text DEFAULT 'moh' NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "brand" text;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "name_he_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "name_en_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "incomplete" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "curated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "search_he" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "search_en" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_base_foods" ADD COLUMN "search_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD COLUMN "unit_kind" text;--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD COLUMN "saved_meal_id" uuid;--> statement-breakpoint
ALTER TABLE "nutrition_foods" ADD COLUMN "alt_name" text;--> statement-breakpoint
ALTER TABLE "nutrition_foods" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "nutrition_foods" ADD COLUMN "unit_kind" text;--> statement-breakpoint
ALTER TABLE "nutrition_foods" ADD COLUMN "unit_weight" real;--> statement-breakpoint
ALTER TABLE "nutrition_favorites" ADD CONSTRAINT "nutrition_favorites_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_favorites" ADD CONSTRAINT "nutrition_favorites_base_food_id_nutrition_base_foods_id_fk" FOREIGN KEY ("base_food_id") REFERENCES "public"."nutrition_base_foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_meal_items" ADD CONSTRAINT "nutrition_meal_items_meal_id_nutrition_meals_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."nutrition_meals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_meal_items" ADD CONSTRAINT "nutrition_meal_items_food_id_nutrition_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."nutrition_foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_meal_items" ADD CONSTRAINT "nutrition_meal_items_base_food_id_nutrition_base_foods_id_fk" FOREIGN KEY ("base_food_id") REFERENCES "public"."nutrition_base_foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_meals" ADD CONSTRAINT "nutrition_meals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nutrition_meal_items_meal_idx" ON "nutrition_meal_items" USING btree ("meal_id");--> statement-breakpoint
CREATE INDEX "nutrition_meals_user_idx" ON "nutrition_meals" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD CONSTRAINT "nutrition_entries_saved_meal_id_nutrition_meals_id_fk" FOREIGN KEY ("saved_meal_id") REFERENCES "public"."nutrition_meals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_base_foods_barcode_idx" ON "nutrition_base_foods" USING btree ("barcode");--> statement-breakpoint
CREATE INDEX "nutrition_foods_user_barcode_idx" ON "nutrition_foods" USING btree ("user_id","barcode");--> statement-breakpoint
-- Everything imported so far is the hand-picked list. Older apps keep downloading exactly these.
UPDATE "nutrition_base_foods" SET "curated" = true;--> statement-breakpoint
-- Searchable right away, also before the full import has run (which folds the names the exact way).
UPDATE "nutrition_base_foods" SET
	"search_he" = trim(regexp_replace(regexp_replace(lower("name_he"), '[''"׳״’`]', '', 'g'), '[[:space:][:punct:]]+', ' ', 'g')),
	"search_en" = trim(regexp_replace(regexp_replace(lower("name_en"), '[''"׳״’`]', '', 'g'), '[[:space:][:punct:]]+', ' ', 'g'));--> statement-breakpoint
UPDATE "nutrition_base_foods" SET "search_text" = "search_he" || ' ' || "search_en";
