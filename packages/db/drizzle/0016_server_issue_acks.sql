CREATE TABLE "server_issue_acks" (
	"user_id" text NOT NULL,
	"issue_key" text NOT NULL,
	"signature" text NOT NULL,
	"severity" text NOT NULL,
	"acked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "server_issue_acks_user_id_issue_key_pk" PRIMARY KEY("user_id","issue_key")
);
--> statement-breakpoint
ALTER TABLE "server_issue_acks" ADD CONSTRAINT "server_issue_acks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;