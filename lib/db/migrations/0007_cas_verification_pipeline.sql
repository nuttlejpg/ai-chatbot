CREATE TABLE IF NOT EXISTS "MathVerificationRun" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid,
	"mode" varchar(32) NOT NULL,
	"status" varchar(32) NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	"contextId" text,
	"source" text,
	"summary" text,
	"diagnostics" json,
	"metadata" json,
	"stepsDefinition" json NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL,
	CONSTRAINT "MathVerificationRun_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MathVerificationStep" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"runId" uuid NOT NULL,
	"stepId" varchar(128) NOT NULL,
	"type" varchar(32) NOT NULL,
	"status" varchar(32) NOT NULL,
	"escalation" varchar(32) NOT NULL,
	"adapter" varchar(64),
	"diagnostics" json NOT NULL,
	"suggestions" json NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL,
	CONSTRAINT "MathVerificationStep_id_pk" PRIMARY KEY("id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "MathVerificationStep_runId_idx" ON "MathVerificationStep" ("runId");
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "MathVerificationRun" ADD CONSTRAINT "MathVerificationRun_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "MathVerificationStep" ADD CONSTRAINT "MathVerificationStep_runId_MathVerificationRun_id_fk" FOREIGN KEY ("runId") REFERENCES "public"."MathVerificationRun"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
