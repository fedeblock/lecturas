-- Los autores entran al índice de texto. El orden de estas sentencias importa
-- y NO es el que generó drizzle-kit; se reordenó y se completó a mano:
--
--   1. `autores_texto` tiene que existir ANTES de que la columna generada la
--      mencione. drizzle-kit emitió el ADD COLUMN generado primero, lo que
--      falla con "column autores_texto does not exist".
--   2. El relleno de las filas existentes tiene que correr ANTES de recrear la
--      columna generada: `ADD COLUMN ... GENERATED ALWAYS AS ... STORED` la
--      calcula para todas las filas en ese instante. Al revés, los libros que
--      ya estaban en el catálogo quedarían sin autores buscables para siempre.
--      drizzle-kit no puede generar este UPDATE: no sabe de dónde sale el dato.
--   3. `DROP COLUMN busqueda` se lleva por delante `edicion_busqueda_idx`, y
--      drizzle-kit NO lo vuelve a crear (su snapshot lo da por existente). El
--      CREATE INDEX del final es a mano, igual que en la migración 0009. Sin
--      él la búsqueda degrada a un recorrido secuencial con todos los tests en
--      verde: no falla, solo se vuelve lenta a medida que crece el catálogo.
ALTER TABLE "edicion" ADD COLUMN "autores_texto" text;--> statement-breakpoint
UPDATE "edicion" e
SET "autores_texto" = agregado.autores
FROM (
  SELECT oa.obra_id, string_agg(a.nombre, ', ' ORDER BY oa.orden, a.id) AS autores
  FROM "obra_autor" oa
  JOIN "autor" a ON a.id = oa.autor_id
  GROUP BY oa.obra_id
) agregado
WHERE e.obra_id = agregado.obra_id;--> statement-breakpoint
ALTER TABLE "edicion" drop column "busqueda";--> statement-breakpoint
ALTER TABLE "edicion" ADD COLUMN "busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('espanol_sin_acentos',
      coalesce("titulo", '') || ' ' ||
      coalesce("autores_texto", '') || ' ' ||
      coalesce("editorial", '') || ' ' ||
      coalesce("sinopsis", ''))) STORED;--> statement-breakpoint
CREATE INDEX "edicion_busqueda_idx" ON "edicion" USING gin ("busqueda");--> statement-breakpoint
ALTER TABLE "ejemplar" DROP CONSTRAINT "ejemplar_edicion_id_edicion_id_fk";--> statement-breakpoint
ALTER TABLE "ejemplar" ADD CONSTRAINT "ejemplar_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_item" DROP CONSTRAINT "lista_item_obra_id_obra_id_fk";--> statement-breakpoint
ALTER TABLE "lista_item" ADD CONSTRAINT "lista_item_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE restrict ON UPDATE no action;
