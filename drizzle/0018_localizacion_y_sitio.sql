-- Renombra `hogar` a `localizacion` y `ubicacion` a `sitio`.
--
-- ESCRITA A MANO, y por un motivo: `drizzle-kit generate` no puede distinguir un
-- renombrado de un «borrar esto y crear aquello» sin preguntarlo, y sin TTY
-- aborta. La alternativa habría sido un DROP + CREATE que se lleva por delante
-- las filas — con una biblioteca real, todos los sitios y a qué sitio pertenece
-- cada ejemplar.
--
-- ALTER ... RENAME no toca ni una fila: cambia el nombre en el catálogo de
-- Postgres y nada más. Los datos, las claves foráneas y los índices sobreviven.
--
-- Se renombran también las restricciones y los índices para que sus nombres
-- sigan coincidiendo con los que Drizzle genera a partir del esquema. Si no, la
-- próxima migración vería una FK con el nombre viejo, creería que sobra y la
-- recrearía sin necesidad.
ALTER TABLE "hogar" RENAME TO "localizacion";--> statement-breakpoint
ALTER TABLE "ubicacion" RENAME TO "sitio";--> statement-breakpoint

ALTER TABLE "usuario" RENAME COLUMN "hogar_id" TO "localizacion_id";--> statement-breakpoint
ALTER TABLE "sitio" RENAME COLUMN "hogar_id" TO "localizacion_id";--> statement-breakpoint
ALTER TABLE "ejemplar" RENAME COLUMN "ubicacion_id" TO "sitio_id";--> statement-breakpoint

ALTER TABLE "localizacion" RENAME CONSTRAINT "hogar_pkey" TO "localizacion_pkey";--> statement-breakpoint
ALTER TABLE "sitio" RENAME CONSTRAINT "ubicacion_pkey" TO "sitio_pkey";--> statement-breakpoint
ALTER TABLE "sitio" RENAME CONSTRAINT "ubicacion_hogar_id_hogar_id_fk" TO "sitio_localizacion_id_localizacion_id_fk";--> statement-breakpoint
ALTER TABLE "usuario" RENAME CONSTRAINT "usuario_hogar_id_hogar_id_fk" TO "usuario_localizacion_id_localizacion_id_fk";--> statement-breakpoint
ALTER TABLE "ejemplar" RENAME CONSTRAINT "ejemplar_ubicacion_id_ubicacion_id_fk" TO "ejemplar_sitio_id_sitio_id_fk";--> statement-breakpoint

ALTER INDEX "ubicacion_hogar_idx" RENAME TO "sitio_localizacion_idx";--> statement-breakpoint
ALTER INDEX "ejemplar_ubicacion_idx" RENAME TO "ejemplar_sitio_idx";--> statement-breakpoint

-- La restricción CHECK menciona la columna por nombre en su expresión, y
-- Postgres la reescribe sola al renombrar la columna. No hace falta tocarla.
-- Se comprueba en la prueba de integración del renombrado.
SELECT 1;
