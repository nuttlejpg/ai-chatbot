CREATE TABLE IF NOT EXISTS "user_llm_configs" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid NOT NULL,
	"provider" text DEFAULT 'openai' NOT NULL,
	"baseUrl" text,
	"apiKeyEncrypted" bytea,
	"model" text,
	"temperature" double precision,
	"maxTokens" integer,
	"seed" integer,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"lastUsedAt" timestamp,
	CONSTRAINT "user_llm_configs_id_pk" PRIMARY KEY("id"),
	CONSTRAINT "user_llm_configs_userId_unique" UNIQUE("userId")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_llm_configs" ADD CONSTRAINT "user_llm_configs_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_llm_configs_userId_idx" ON "user_llm_configs" ("userId");
