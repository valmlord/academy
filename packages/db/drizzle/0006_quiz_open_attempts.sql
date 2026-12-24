CREATE TABLE "quiz_open_attempts" (
	"user_id" text NOT NULL,
	"course_id" text NOT NULL,
	"lesson_id" text NOT NULL,
	"check_id" text NOT NULL,
	"attempt_id" uuid NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"quiz_hash" text NOT NULL,
	CONSTRAINT "quiz_open_attempts_pkey" PRIMARY KEY("user_id","course_id","lesson_id","check_id"),
	CONSTRAINT "quiz_open_attempts_check_id_check" CHECK ("quiz_open_attempts"."check_id" <> ''),
	CONSTRAINT "quiz_open_attempts_quiz_hash_check" CHECK ("quiz_open_attempts"."quiz_hash" <> '')
);
--> statement-breakpoint
ALTER TABLE "quiz_open_attempts" ADD CONSTRAINT "quiz_open_attempts_lesson_progress_fk" FOREIGN KEY ("user_id","course_id","lesson_id") REFERENCES "public"."lesson_progress"("user_id","course_id","lesson_id") ON DELETE cascade ON UPDATE no action;