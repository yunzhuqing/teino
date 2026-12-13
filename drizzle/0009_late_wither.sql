ALTER TABLE "models" ADD COLUMN "billing_rules" jsonb;--> statement-breakpoint
ALTER TABLE "request_logs" ADD COLUMN "usage_detail" jsonb;