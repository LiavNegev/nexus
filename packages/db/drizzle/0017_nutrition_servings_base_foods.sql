CREATE TABLE "nutrition_base_food_servings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label_he" text NOT NULL,
	"label_en" text NOT NULL,
	"grams" real NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nutrition_base_foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"category" text NOT NULL,
	"name_he" text NOT NULL,
	"name_en" text NOT NULL,
	"emoji" text,
	"calories" real NOT NULL,
	"protein" real NOT NULL,
	"carbs" real NOT NULL,
	"fat" real NOT NULL,
	"source" text NOT NULL,
	"source_url" text NOT NULL,
	"source_code" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD COLUMN "log_mode" text;--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD COLUMN "base_food_id" uuid;--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD COLUMN "serving_key" text;--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD COLUMN "serving_grams" real;--> statement-breakpoint
ALTER TABLE "nutrition_base_food_servings" ADD CONSTRAINT "nutrition_base_food_servings_food_id_nutrition_base_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."nutrition_base_foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_base_food_servings_food_key_idx" ON "nutrition_base_food_servings" USING btree ("food_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_base_foods_slug_idx" ON "nutrition_base_foods" USING btree ("slug");--> statement-breakpoint
ALTER TABLE "nutrition_entries" ADD CONSTRAINT "nutrition_entries_base_food_id_nutrition_base_foods_id_fk" FOREIGN KEY ("base_food_id") REFERENCES "public"."nutrition_base_foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Entries from before this migration: only the new column is filled; amount, unit and the
-- stored totals stay exactly as they were, so every day adds up to the same numbers.
UPDATE "nutrition_entries" SET "log_mode" = CASE WHEN "unit" = 'unit' THEN 'serving' ELSE 'weight' END WHERE "log_mode" IS NULL;
