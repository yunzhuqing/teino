CREATE TYPE "public"."billing_unit" AS ENUM('token', 'image');--> statement-breakpoint
ALTER TYPE "public"."api_type" ADD VALUE 'openai_images';--> statement-breakpoint
ALTER TABLE "models" ADD COLUMN "billing_unit" "billing_unit" DEFAULT 'token' NOT NULL;--> statement-breakpoint
ALTER TABLE "request_logs" ADD COLUMN "image_count" integer DEFAULT 0 NOT NULL;