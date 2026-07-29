import { prestamosAbiertos } from '$lib/server/ejemplares/prestamos';
import { misLecturas } from '$lib/server/lecturas';
import { resumenCatalogo, temasFrecuentes, terminadosEsteAnio } from '$lib/server/inicio';
import type { PageServerLoad } from './$types';

const MUESTRA_PRESTAMOS = 3;

/**
 * El inicio no es un menú: es el escritorio. Responde en este orden a las
 * cuatro preguntas con las que alguien abre la aplicación (§6 del handout):
 *
 *   1. ¿En qué iba?          → Leyendo ahora, con progreso
 *   2. ¿Qué me recomendaron? → BLOQUEADA: no existe la tabla `recomendacion`
 *   3. ¿Qué falta en casa?   → Prestado ahora
 *   4. No sé qué leer        → Temas y el estante de lo terminado
 *
 * La pregunta 2 está anotada en docs/roadmap.md: §11 del handout afirma que
 * las recomendaciones están modeladas en el esquema, y no lo están.
 */
export const load: PageServerLoad = async ({ locals }) => {
  const u = locals.usuario!;

  const [abiertos, leyendo, resumen, temas, terminados] = await Promise.all([
    prestamosAbiertos(),
    misLecturas(u.id, 'leyendo'),
    resumenCatalogo(),
    temasFrecuentes(),
    terminadosEsteAnio(u.id)
  ]);

  return {
    leyendo,
    resumen,
    temas,
    terminados,
    prestamosAbiertos: abiertos.slice(0, MUESTRA_PRESTAMOS),
    totalPrestamos: abiertos.length
  };
};
