CREATE TABLE "retired_spaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"layout" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"retired_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "shares_instance_grantee_idx";--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "item_key" text;--> statement-breakpoint
ALTER TABLE "retired_spaces" ADD CONSTRAINT "retired_spaces_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_instance_item_grantee_key" UNIQUE NULLS NOT DISTINCT("instance_id","item_key","grantee_id");--> statement-breakpoint
-- ADR-022: spaces are removed. Keep every saved space (with its current layout) before 0015 drops the tables.
INSERT INTO "retired_spaces" ("id", "owner_id", "name", "layout", "created_at")
SELECT s."id", s."owner_id", s."name", v."layout", s."created_at"
FROM "spaces" s
LEFT JOIN "space_versions" v ON v."space_id" = s."id" AND v."version" = s."current_version";--> statement-breakpoint
-- ADR-022: finances, nutrition and the printer are no longer shareable. Record each such share in the
-- audit log (who had what, and why it ended), then remove it.
INSERT INTO "audit_log" ("actor_id", "action", "target", "meta")
SELECT i."owner_id", 'share.delete', 'instance:' || i."id",
       jsonb_build_object('grantee', sh."grantee_id", 'permission', sh."permission", 'module', i."module", 'reason', 'module_not_shareable')
FROM "shares" sh JOIN "module_instances" i ON i."id" = sh."instance_id"
WHERE i."module" IN ('finance', 'nutrition', 'printer');--> statement-breakpoint
DELETE FROM "shares" sh USING "module_instances" i
WHERE i."id" = sh."instance_id" AND i."module" IN ('finance', 'nutrition', 'printer');
