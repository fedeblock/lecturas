ALTER TABLE "ejemplar" ALTER COLUMN "estado" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "ejemplar" ALTER COLUMN "estado" SET DEFAULT 'disponible'::text;--> statement-breakpoint
UPDATE "ejemplar" SET "estado" = 'disponible' WHERE "estado" = 'ausente';--> statement-breakpoint
DROP TYPE "public"."estado_ejemplar";--> statement-breakpoint
CREATE TYPE "public"."estado_ejemplar" AS ENUM('disponible', 'prestado');--> statement-breakpoint
ALTER TABLE "ejemplar" ALTER COLUMN "estado" SET DEFAULT 'disponible'::"public"."estado_ejemplar";--> statement-breakpoint
ALTER TABLE "ejemplar" ALTER COLUMN "estado" SET DATA TYPE "public"."estado_ejemplar" USING "estado"::"public"."estado_ejemplar";