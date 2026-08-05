-- Los índices del muro de actividad (spec 2026-08-05-actividad, §4).
--
-- Van COMPUESTOS por (actor, fecha) y no sueltos por fecha, porque
-- `/perfil/[id]` filtra por actor y ordena por fecha EN CADA RAMA del UNION: un
-- índice solo sobre la fecha obliga igual a leer y descartar las filas de los
-- demás. Los índices sueltos por actor que ya existen —`lectura_usuario_idx`,
-- `resena_obra_idx`— no sirven para esto y se conservan porque los usan otras
-- consultas.
--
-- Escritos a mano y no generados por drizzle-kit: son índices de LECTURA, no
-- invariantes del modelo, y meterlos en `schema/*.ts` obligaría a tocar cinco
-- ficheros de dominio para una función que no cambia ninguno.

-- El `partition by propietario_id order by creado` de la función de ventana que
-- arma las ráfagas. Sin él, agrupar 1857 altas es una ordenación completa.
CREATE INDEX "ejemplar_actividad_idx" ON "ejemplar" ("propietario_id", "creado");--> statement-breakpoint

-- Parcial: hoy hay 0 ejemplares retirados y la mayoría de las bajas nunca dejan
-- fila (ver el comentario de `ejemplar.retirado_en`). Un índice total cargaría
-- 1857 filas para servir ninguna.
CREATE INDEX "ejemplar_baja_idx" ON "ejemplar" ("propietario_id", "retirado_en")
  WHERE "retirado_en" IS NOT NULL;--> statement-breakpoint

CREATE INDEX "lectura_registro_idx" ON "lectura" ("usuario_id", "creada");--> statement-breakpoint
CREATE INDEX "lectura_inicio_idx" ON "lectura" ("usuario_id", "inicio")
  WHERE "inicio" IS NOT NULL;--> statement-breakpoint

-- Uno solo para «terminó» y «abandonó»: los dos eventos salen de la MISMA
-- columna y los distingue `estado`, no la fecha. Ver el spec, §2.
CREATE INDEX "lectura_fin_idx" ON "lectura" ("usuario_id", "fin")
  WHERE "fin" IS NOT NULL;--> statement-breakpoint

CREATE INDEX "resena_actividad_idx" ON "resena" ("usuario_id", "creada");--> statement-breakpoint

CREATE INDEX "lista_actividad_idx" ON "lista" ("propietario_id", "creada")
  WHERE "visibilidad" = 'familia';--> statement-breakpoint

-- Por `agregado_por` y NO por el dueño de la lista: las listas colaborativas
-- existen, y en una lista de Marina puede haber ítems que puso Fede.
CREATE INDEX "lista_item_actividad_idx" ON "lista_item" ("agregado_por", "agregado");--> statement-breakpoint

-- Por `lectura_id` y no por el autor: `nota` no tiene columna de autor — cuelga
-- de la lectura, y el actor sale de ese join.
CREATE INDEX "nota_actividad_idx" ON "nota" ("lectura_id", "creada")
  WHERE "visibilidad" = 'familia';--> statement-breakpoint

-- Sueltos por fecha, y es la excepción deliberada: `prestamo` no tiene columna
-- de prestamista —quien presta es el DUEÑO del ejemplar—, así que no hay
-- ninguna columna propia por la que componer.
CREATE INDEX "prestamo_desde_idx" ON "prestamo" ("desde");--> statement-breakpoint
CREATE INDEX "prestamo_hasta_idx" ON "prestamo" ("hasta")
  WHERE "hasta" IS NOT NULL;--> statement-breakpoint

CREATE INDEX "recomendacion_actividad_idx" ON "recomendacion" ("de_usuario_id", "creado");
