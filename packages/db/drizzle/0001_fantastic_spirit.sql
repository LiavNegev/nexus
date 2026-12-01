CREATE TABLE "container_samples" (
	"ts" timestamp with time zone NOT NULL,
	"interval_s" integer DEFAULT 30 NOT NULL,
	"name" text NOT NULL,
	"cpu_pct" real,
	"mem_used" bigint,
	"mem_limit" bigint,
	"net_rx" real,
	"net_tx" real
);
--> statement-breakpoint
CREATE TABLE "host_samples" (
	"ts" timestamp with time zone NOT NULL,
	"interval_s" integer DEFAULT 30 NOT NULL,
	"cpu_pct" real,
	"mem_used" bigint,
	"mem_total" bigint,
	"load1" real,
	"temp_c" real
);
--> statement-breakpoint
CREATE INDEX "container_samples_name_ts_idx" ON "container_samples" USING btree ("name","ts");--> statement-breakpoint
CREATE INDEX "host_samples_ts_idx" ON "host_samples" USING btree ("ts");