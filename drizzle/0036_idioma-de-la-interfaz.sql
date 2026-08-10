-- En qué idioma ve la interfaz cada cuenta, para que la app pueda publicarse y
-- alguien que no lea castellano la pueda usar.
--
-- La columna es NULLABLE y el nulo NO es un dato faltante: significa «seguí al
-- navegador». Es lo mismo que `tema = 'sistema'` significa para la paleta, con
-- otra forma, y la forma la decide el mecanismo: la cadena de estrategias de
-- Paraglide avanza al siguiente eslabón —`preferredLanguage`— cuando la
-- estrategia devuelve `undefined`. Un tercer valor `'navegador'` habría que
-- traducirlo a `undefined` en el camino, que es escribir un adaptador para no
-- tener un nulo.
--
-- Por eso tampoco lleva DEFAULT: todas las cuentas que ya existen arrancan en
-- nulo, es decir siguiendo al navegador, y quien quiera fijar un idioma lo
-- elige en su perfil. Nadie queda clavado en español por una migración.
CREATE TYPE "idioma_usuario" AS ENUM('es', 'en');--> statement-breakpoint

ALTER TABLE "usuario" ADD COLUMN "idioma" "idioma_usuario";
