DO $$ BEGIN
 CREATE TYPE "public"."math_agent_diagnostic_status" AS ENUM('pending', 'running', 'success', 'warning', 'error');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."math_agent_session_mode" AS ENUM('autonomous', 'interactive', 'evaluation', 'custom');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."math_agent_step_verification_status" AS ENUM('pending', 'verified', 'rejected', 'skipped');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."math_agent_trace_event_type" AS ENUM('prompt', 'response', 'tool_call', 'tool_result', 'verification');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_diagnostics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid,
	"status" "math_agent_diagnostic_status" DEFAULT 'pending' NOT NULL,
	"summary" text,
	"details" jsonb,
	"scheduled_for" timestamp,
	"started_at" timestamp,
	"completed_at" timestamp,
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_memory" (
	"session_id" uuid NOT NULL,
	"key" varchar(128) NOT NULL,
	"value" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "math_agent_memory_session_id_key_pk" PRIMARY KEY("session_id","key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"diagnostic_id" uuid NOT NULL,
	"name" varchar(128) NOT NULL,
	"value" numeric(18, 6),
	"unit" varchar(32),
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"mode" "math_agent_session_mode" NOT NULL,
	"goal" text,
	"label" varchar(128),
	"config" jsonb,
	"constraints" jsonb,
	"feature_flags" jsonb,
	"custom_seed" jsonb,
	"model_metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"step_index" integer NOT NULL,
	"input_payload" jsonb NOT NULL,
	"output_payload" jsonb,
	"rule_used" text,
	"justification" text,
	"rendered_latex" text,
	"confidence" numeric(6, 3),
	"heuristic_marker" varchar(64),
	"verification_status" "math_agent_step_verification_status" DEFAULT 'pending' NOT NULL,
	"verification_details" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_trace_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trace_id" uuid NOT NULL,
	"step_id" uuid,
	"event_type" "math_agent_trace_event_type" NOT NULL,
	"role" varchar(32),
	"payload" jsonb NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_agent_traces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"label" varchar(128),
	"kind" varchar(64),
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"started_at" timestamp,
	"completed_at" timestamp
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_diagnostics" ADD CONSTRAINT "math_agent_diagnostics_session_id_math_agent_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."math_agent_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_memory" ADD CONSTRAINT "math_agent_memory_session_id_math_agent_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."math_agent_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_metrics" ADD CONSTRAINT "math_agent_metrics_diagnostic_id_math_agent_diagnostics_id_fk" FOREIGN KEY ("diagnostic_id") REFERENCES "public"."math_agent_diagnostics"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_steps" ADD CONSTRAINT "math_agent_steps_session_id_math_agent_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."math_agent_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_trace_events" ADD CONSTRAINT "math_agent_trace_events_trace_id_math_agent_traces_id_fk" FOREIGN KEY ("trace_id") REFERENCES "public"."math_agent_traces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_trace_events" ADD CONSTRAINT "math_agent_trace_events_step_id_math_agent_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."math_agent_steps"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "math_agent_traces" ADD CONSTRAINT "math_agent_traces_session_id_math_agent_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."math_agent_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "math_agent_metrics_diagnostic_name_idx" ON "math_agent_metrics" USING btree ("diagnostic_id","name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "math_agent_steps_session_index_idx" ON "math_agent_steps" USING btree ("session_id","step_index");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "math_agent_trace_events_trace_created_at_idx" ON "math_agent_trace_events" USING btree ("trace_id","created_at");