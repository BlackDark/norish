CREATE TABLE "user_bring_config" (
	"user_id" text PRIMARY KEY NOT NULL,
	"email_enc" text NOT NULL,
	"password_enc" text NOT NULL,
	"list_uuid" text,
	"list_name" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_bring_config" ADD CONSTRAINT "user_bring_config_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;