-- Se va `documento_semantico`, el almacén heredado de la búsqueda semántica.
--
-- Lo reemplazó `fragmento_semantico`, que es la que usan el indexador y
-- `buscarSemantica`. La vieja quedó en pie sin que nada la escribiera ni la
-- leyera: 0 filas en desarrollo, en pruebas y en producción, 0 referencias en
-- `src/` y `scripts/`, y ninguna mención en el roadmap ni en ningún diseño.
--
-- La única referencia que tenía era una PRUEBA que comprobaba que la búsqueda
-- la ignora —insertaba un «documento heredado» con coincidencia perfecta y
-- verificaba que no salía en los resultados—. Esa comprobación deja de tener
-- sentido cuando la tabla no existe: lo que afirmaba pasa a ser imposible de
-- violar, así que la prueba se recorta en vez de conservarse.
--
-- No hay nada que preservar: la tabla nunca tuvo una fila. Si algún día vuelve
-- a hacer falta un almacén por documento, se crea de nuevo con la forma que
-- pida ese momento y no con la que quedó de la primera versión.
DROP TABLE IF EXISTS "documento_semantico";--> statement-breakpoint

-- El enum solo lo usaba esa tabla, así que se va con ella: dejarlo sería
-- exactamente el mismo peso muerto que motivó esta migración.
DROP TYPE IF EXISTS "public"."tipo_documento_semantico";
