CREATE TYPE "public"."tema_usuario" AS ENUM('sistema', 'dia', 'noche');--> statement-breakpoint
ALTER TABLE "usuario" ADD COLUMN "tema" "tema_usuario" DEFAULT 'sistema' NOT NULL;