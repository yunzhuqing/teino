ALTER TABLE "request_logs" ADD COLUMN "client_ip" text;--> statement-breakpoint
ALTER TABLE "request_logs" ADD COLUMN "source_host" text;--> statement-breakpoint
ALTER TABLE "request_logs" ADD COLUMN "user_agent" text;