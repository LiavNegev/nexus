CREATE TABLE "image_update_checks" (
	"container_name" text PRIMARY KEY NOT NULL,
	"image" text NOT NULL,
	"image_id" text NOT NULL,
	"status" text NOT NULL,
	"remote_digest" text,
	"error" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
