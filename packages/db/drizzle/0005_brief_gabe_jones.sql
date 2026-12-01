CREATE TABLE "finance_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"currency" text DEFAULT 'ILS' NOT NULL,
	"balance" double precision,
	"balance_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finance_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"credentials_enc" text NOT NULL,
	"status" text DEFAULT 'idle' NOT NULL,
	"last_error_type" text,
	"last_error_message" text,
	"sync_requested_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"auto_sync" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finance_sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"ok" boolean,
	"error_type" text,
	"error_message" text,
	"accounts" integer,
	"new_transactions" integer
);
--> statement-breakpoint
CREATE TABLE "finance_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"external_key" text NOT NULL,
	"date" timestamp with time zone NOT NULL,
	"processed_date" timestamp with time zone,
	"description" text NOT NULL,
	"memo" text,
	"amount" double precision NOT NULL,
	"currency" text DEFAULT 'ILS' NOT NULL,
	"original_amount" double precision,
	"original_currency" text,
	"pending" boolean DEFAULT false NOT NULL,
	"installment_number" integer,
	"installment_total" integer,
	"provider_category" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance_accounts" ADD CONSTRAINT "finance_accounts_connection_id_finance_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."finance_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_accounts" ADD CONSTRAINT "finance_accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_connections" ADD CONSTRAINT "finance_connections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_sync_runs" ADD CONSTRAINT "finance_sync_runs_connection_id_finance_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."finance_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_transactions" ADD CONSTRAINT "finance_transactions_account_id_finance_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."finance_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_transactions" ADD CONSTRAINT "finance_transactions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finance_accounts_connection_external_idx" ON "finance_accounts" USING btree ("connection_id","external_id");--> statement-breakpoint
CREATE INDEX "finance_connections_user_idx" ON "finance_connections" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "finance_sync_runs_connection_idx" ON "finance_sync_runs" USING btree ("connection_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "finance_transactions_account_key_idx" ON "finance_transactions" USING btree ("account_id","external_key");--> statement-breakpoint
CREATE INDEX "finance_transactions_user_date_idx" ON "finance_transactions" USING btree ("user_id","date");