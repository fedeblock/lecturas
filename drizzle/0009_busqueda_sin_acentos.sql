CREATE TEXT SEARCH CONFIGURATION espanol_sin_acentos (COPY = spanish);--> statement-breakpoint
ALTER TEXT SEARCH CONFIGURATION espanol_sin_acentos
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, spanish_stem;--> statement-breakpoint
ALTER TABLE "edicion" drop column "busqueda";--> statement-breakpoint
ALTER TABLE "edicion" ADD COLUMN "busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('espanol_sin_acentos',
      coalesce("titulo", '') || ' ' ||
      coalesce("editorial", '') || ' ' ||
      coalesce("sinopsis", ''))) STORED;--> statement-breakpoint
CREATE INDEX "edicion_busqueda_idx" ON "edicion" USING gin ("busqueda");