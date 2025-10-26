CREATE TABLE IF NOT EXISTS "math_sessions" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"engine" varchar(32) NOT NULL,
	"mode" varchar(32) NOT NULL,
	"problem" text NOT NULL,
	"status" varchar(32) NOT NULL,
	"deterministic" boolean DEFAULT false NOT NULL,
	"seed" integer,
	"max_steps" integer DEFAULT 15 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "math_sessions_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "math_sessions" ADD CONSTRAINT "math_sessions_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
	WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_steps" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"index" integer NOT NULL,
	"input" text NOT NULL,
	"rule" varchar(64) NOT NULL,
	"result" text NOT NULL,
	"confidence" double precision NOT NULL,
	"justification" text NOT NULL,
	"tool" varchar(128),
	"verification_status" varchar(32) NOT NULL,
	"latex" text,
	"metadata" json,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "math_steps_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "math_steps" ADD CONSTRAINT "math_steps_session_id_math_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."math_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
	WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "math_steps_session_index_unique" ON "math_steps" ("session_id","index");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "math_graph_checkpoints" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"step_index" integer NOT NULL,
	"state" json NOT NULL,
	"extras" json,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "math_graph_checkpoints_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "math_graph_checkpoints" ADD CONSTRAINT "math_graph_checkpoints_session_id_math_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."math_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
	WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "math_graph_checkpoint_session_unique" ON "math_graph_checkpoints" ("session_id");
