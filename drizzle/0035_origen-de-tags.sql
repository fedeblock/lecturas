-- Cada vínculo de `edicion_tag` pasa a llevar el conjunto de orígenes que lo
-- afirman, para que el sync de Calibre pueda reflejar sus borrados sin pisar
-- lo que no es suyo.
--
-- Hasta acá el sync solo insertaba: un tag quitado en Calibre no se quitaba
-- nunca del catálogo, y encima su huella quedaba absorbida en `calibre_espejo`,
-- así que ese libro no se volvía a mirar. Para poder borrar hace falta saber
-- qué vínculos son de Calibre; y para no destruir el trabajo del
-- enriquecimiento, saber cuáles además son de otro.
--
-- Son tres booleanas y no una fila por origen porque así la clave primaria
-- sigue siendo `(edicion_id, tag_id)`: los seis sitios que leen tags —facetas,
-- ficha, explorar, inicio, búsqueda de texto e índice semántico— quedan
-- exactamente como estaban, sin `distinct`.
ALTER TABLE "edicion_tag"
  ADD COLUMN "de_calibre" boolean DEFAULT false NOT NULL,
  ADD COLUMN "de_enriquecimiento" boolean DEFAULT false NOT NULL,
  ADD COLUMN "de_usuario" boolean DEFAULT false NOT NULL;--> statement-breakpoint

-- Todo lo que hay hoy vino de Calibre, y está verificado por los dos lados:
-- ningún otro llamador de `altaLibro` pasa tags —ni el importador CSV, ni la
-- ingesta de escaneos, ni el alta manual— y ninguna propuesta de
-- enriquecimiento aplicó tags todavía (0 filas con `campos_aplicados ? 'tags'`).
--
-- Marcarlos es lo que hace que la primera corrida del sync después de esta
-- migración limpie de una vez los tags que ya sobran. Sin esto quedarían fuera
-- de la reconciliación para siempre.
UPDATE "edicion_tag" SET "de_calibre" = true;
