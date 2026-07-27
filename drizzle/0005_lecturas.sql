CREATE TYPE "public"."estado_lectura" AS ENUM('pendiente', 'leyendo', 'terminado', 'abandonado');--> statement-breakpoint
CREATE TYPE "public"."visibilidad" AS ENUM('privada', 'familia');--> statement-breakpoint
CREATE TABLE "lectura" (
	"id" serial PRIMARY KEY NOT NULL,
	"usuario_id" integer NOT NULL,
	"edicion_id" integer NOT NULL,
	"estado" "estado_lectura" DEFAULT 'pendiente' NOT NULL,
	"inicio" timestamp with time zone,
	"fin" timestamp with time zone,
	"progreso_pct" integer DEFAULT 0 NOT NULL,
	"valoracion" integer,
	CONSTRAINT "lectura_progreso_ck" CHECK ("lectura"."progreso_pct" between 0 and 100),
	CONSTRAINT "lectura_valoracion_ck" CHECK ("lectura"."valoracion" is null or "lectura"."valoracion" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "nota" (
	"id" serial PRIMARY KEY NOT NULL,
	"lectura_id" integer NOT NULL,
	"texto" text NOT NULL,
	"pagina" integer,
	"visibilidad" "visibilidad" DEFAULT 'privada' NOT NULL,
	"creada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lectura" ADD CONSTRAINT "lectura_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lectura" ADD CONSTRAINT "lectura_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nota" ADD CONSTRAINT "nota_lectura_id_lectura_id_fk" FOREIGN KEY ("lectura_id") REFERENCES "public"."lectura"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lectura_usuario_idx" ON "lectura" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "lectura_edicion_idx" ON "lectura" USING btree ("edicion_id");--> statement-breakpoint
CREATE INDEX "nota_lectura_idx" ON "nota" USING btree ("lectura_id");