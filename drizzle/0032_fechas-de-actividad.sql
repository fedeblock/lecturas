ALTER TABLE "lectura" ADD COLUMN "creada" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "lectura" ADD COLUMN "actualizada" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "lista_item" ADD COLUMN "agregado" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint

-- Las filas que ya existían no se quedan con la fecha de la migración si hay
-- algo mejor en la propia fila. `creada` toma la primera fecha conocida de esa
-- lectura y `actualizada` la última: no es exacto —nadie guardó cuándo se
-- registró— pero es lo más cercano a la verdad que hay, y bastante mejor que
-- decir que toda la biblioteca se cargó el día del despliegue.
--
-- Las lecturas «pendiente» no tienen ni `inicio` ni `fin`, así que esas SÍ se
-- quedan con `now()`. Es justo el caso que motivó las columnas.
UPDATE "lectura"
SET "creada"     = coalesce("inicio", "fin", "creada"),
    "actualizada" = coalesce("fin", "inicio", "actualizada")
WHERE "inicio" IS NOT NULL OR "fin" IS NOT NULL;

-- `lista_item` no tiene ninguna fecha de la que tirar: sus filas viejas se
-- quedan con la de hoy, a sabiendas. Está escrito en el esquema y en el spec.