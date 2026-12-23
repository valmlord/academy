CREATE TABLE "account_deletions" (
	"user_id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_deletions_user_id_check" CHECK ("account_deletions"."user_id" <> '')
);
