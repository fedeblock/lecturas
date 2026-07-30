-- La clave foránea que `desde_prestamo_id` decía tener y no tenía.
--
-- La columna se agregó en 0020 con su comentario afirmando «es una clave foránea y
-- no un booleano», pero la migración emitió un `integer` pelado: no había
-- restricción ninguna. Un id podía quedar apuntando a una fila borrada y la ficha
-- seguía diciendo «se lo pasaron».
--
-- Antes de crear la restricción hay que limpiar lo que ya esté colgando, o el ALTER
-- falla al validar. En una base donde nunca se borró un préstamo esto no toca nada;
-- en las de desarrollo y pruebas, donde sí se borraron, deja en NULL exactamente los
-- enlaces roídos y nada más.
UPDATE "prestamo" p
   SET "desde_prestamo_id" = NULL
 WHERE p."desde_prestamo_id" IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM "prestamo" q WHERE q."id" = p."desde_prestamo_id");
--> statement-breakpoint
-- ON DELETE SET NULL y no RESTRICT ni CASCADE: un eslabón se puede borrar —para eso
-- existe `borrarPrestamo`, para el error de carga— y lo correcto con el siguiente es
-- dejarlo en pie como préstamo normal. Si la etapa anterior nunca existió, esta no
-- vino de ningún traspaso. RESTRICT obligaría a deshacer la cadena de atrás para
-- adelante, y CASCADE borraría préstamos que son reales.
ALTER TABLE "prestamo" ADD CONSTRAINT "prestamo_desde_prestamo_id_prestamo_id_fk" FOREIGN KEY ("desde_prestamo_id") REFERENCES "public"."prestamo"("id") ON DELETE set null ON UPDATE no action;
