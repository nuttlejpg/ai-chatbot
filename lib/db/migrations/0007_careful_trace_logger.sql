CREATE TABLE IF NOT EXISTS "math_agent_traces" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"prompt" text NOT NULL,
	"mode" varchar(32) NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"duration_ms" integer,
	"seeds" json NOT NULL,
	"tool_ids" json NOT NULL,
	"metadata" json NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"completed_at" timestamp,
	CONSTRAINT "math_agent_traces_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "math_agent_traces" ADD CONSTRAINT "math_agent_traces_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
	WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_trace_events" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"trace_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"type" varchar(32) NOT NULL,
	"payload" json NOT NULL,
	"tool_id" varchar(64),
	"duration_ms" integer,
	"created_at" timestamp NOT NULL,
	CONSTRAINT "math_agent_trace_events_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "math_agent_trace_events" ADD CONSTRAINT "math_agent_trace_events_trace_id_math_agent_traces_id_fk" FOREIGN KEY ("trace_id") REFERENCES "public"."math_agent_traces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
	WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "math_agent_trace_events_trace_sequence_idx" ON "math_agent_trace_events" ("trace_id", "sequence");
