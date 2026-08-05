CREATE TABLE "resena" (
	"id" serial PRIMARY KEY NOT NULL,
	"usuario_id" integer NOT NULL,
	"obra_id" integer NOT NULL,
	"puntaje" integer NOT NULL,
	"texto" text,
	"creada" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resena_puntaje_ck" CHECK ("resena"."puntaje" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "lectura" DROP CONSTRAINT "lectura_valoracion_ck";--> statement-breakpoint
ALTER TABLE "resena" ADD CONSTRAINT "resena_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resena" ADD CONSTRAINT "resena_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "resena_usuario_obra_uq" ON "resena" USING btree ("usuario_id","obra_id");--> statement-breakpoint
CREATE INDEX "resena_obra_idx" ON "resena" USING btree ("obra_id");--> statement-breakpoint

-- Lo que había en `lectura.valoracion`, volcado ANTES de tirar la columna.
-- drizzle-kit generó el DROP a secas; sin estas cuatro líneas la migración
-- borraba en silencio las valoraciones que alguien ya había puesto.
--
-- `max` y no `avg` ni «la última»: el group by colapsa DOS ejes a la vez —varias
-- lecturas de la misma edición, y varias ediciones de la misma obra— y en los dos
-- casos la pregunta es la misma, «¿cuánto le gustó?». El máximo es el único
-- agregado que no inventa un valor que nadie eligió; el promedio de un 4 y un 5
-- daría 4,5, que ni es un puntaje válido ni lo puso nunca nadie.
INSERT INTO "resena" ("usuario_id", "obra_id", "puntaje")
SELECT l."usuario_id", e."obra_id", max(l."valoracion")
FROM "lectura" l
JOIN "edicion" e ON e."id" = l."edicion_id"
WHERE l."valoracion" IS NOT NULL
GROUP BY l."usuario_id", e."obra_id";--> statement-breakpoint

ALTER TABLE "lectura" DROP COLUMN "valoracion";