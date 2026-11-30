-- `formatos` pasa de "EPUB,MOBI" a [{"formato":"EPUB","bytes":null},...].
--
-- Escrita a mano. drizzle-kit genera un `SET DATA TYPE jsonb` desnudo que
-- Postgres rechaza (no hay cast implícito de text a jsonb), y aun si lo
-- hubiera, "EPUB,MOBI" no es JSON válido. Un `USING` tampoco sirve: Postgres
-- no admite subconsultas en una expresión de transformación, y partir la lista
-- conservando su orden necesita una. De ahí columna nueva, UPDATE y rename,
-- en vez de construir el JSON concatenando texto.
--
-- `bytes` queda en null: el tamaño no está en la columna vieja y lo rellena el
-- primer sync posterior. La interfaz muestra "tamaño desconocido" mientras
-- tanto, que es un estado que necesita de todas formas — una biblioteca real
-- tiene un EPUB con uncompressed_size = 0.
--
-- El `with ordinality` y el `order by` no son decorativos: el orden de la
-- lista es significativo, porque el primer formato es el que recibe quien
-- descarga sin elegir.
ALTER TABLE "ejemplar" ADD COLUMN "formatos_jsonb" jsonb;
--> statement-breakpoint
UPDATE "ejemplar" e SET "formatos_jsonb" = (
  SELECT jsonb_agg(
           jsonb_build_object('formato', upper(btrim(f)), 'bytes', NULL)
           ORDER BY orden
         )
  FROM unnest(string_to_array(e."formatos", ',')) WITH ORDINALITY AS t(f, orden)
  WHERE btrim(f) <> ''
)
WHERE e."formatos" IS NOT NULL AND btrim(e."formatos") <> '';
--> statement-breakpoint
ALTER TABLE "ejemplar" DROP COLUMN "formatos";
--> statement-breakpoint
ALTER TABLE "ejemplar" RENAME COLUMN "formatos_jsonb" TO "formatos";
