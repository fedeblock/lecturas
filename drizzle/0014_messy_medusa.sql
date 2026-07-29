CREATE TYPE "public"."estado_trabajo_enriquecimiento" AS ENUM('pendiente', 'completado', 'error');--> statement-breakpoint
CREATE TABLE "trabajo_enriquecimiento" (
	"id" serial PRIMARY KEY NOT NULL,
	"isbn13" text NOT NULL,
	"estado" "estado_trabajo_enriquecimiento" DEFAULT 'pendiente' NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"proximo_intento" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_error" text,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "trabajo_enriquecimiento_isbn13_uq" ON "trabajo_enriquecimiento" USING btree ("isbn13");