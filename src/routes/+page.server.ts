import { prestamosAbiertos } from '$lib/server/ejemplares/prestamos';
import { m } from '$lib/paraglide/messages.js';
import { misLecturas } from '$lib/server/lecturas';
import { resumenLectorPorEdicion } from '$lib/server/lecturas/marcas';
import { resumenCatalogo, temasFrecuentes, terminadosEsteAnio } from '$lib/server/inicio';
import { marcarVista, recomendacionesPara } from '$lib/server/social/recomendaciones';
import { conPromedio } from '$lib/server/social/resenas';
import { actividad } from '$lib/server/actividad';
import { fail } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

const MUESTRA_PRESTAMOS = 3;

/**
 * Cuántos hechos de la casa se ven en el inicio.
 *
 * Cinco y no diez: el inicio responde cuatro preguntas antes de llegar acá, y el
 * muro es la quinta —«¿qué pasó?»—, no la primera. Quien quiera más abre la
 * página de una persona, que sí pagina.
 */
const MUESTRA_ACTIVIDAD = 5;

/**
 * Cuántos de esos cinco puede ocupar UNA misma persona.
 *
 * Dos, porque el bloque contesta «¿qué pasó en la biblioteca?» y con cinco renglones
 * del mismo nombre contesta «¿qué hiciste vos?». Medido en producción: de los
 * últimos 40 hechos, 15 eran de una cuenta y 4 de otra, así que una tarde activa
 * se comía el bloque entero.
 *
 * No esconde a nadie —la actividad completa de cada uno está en su perfil, a un
 * clic del nombre— y no saca la propia, que se decidió que va incluida: reparte.
 */
const MAX_POR_ACTOR = 2;

/**
 * El inicio no es un menú: es el escritorio. Responde en este orden a las
 * cuatro preguntas con las que alguien abre la aplicación (§6 del handout):
 *
 *   1. ¿En qué iba?          → Leyendo ahora, con progreso
 *   2. ¿Qué me recomendaron? → Te recomendaron, hasta que se marca como visto
 *   3. ¿Qué falta en casa?   → Prestado ahora
 *   4. No sé qué leer        → Temas y el estante de lo terminado
 *
 * La 2 estuvo bloqueada hasta la migración 0022: §11 del handout afirmaba que las
 * recomendaciones estaban modeladas en el esquema y no lo estaban. Ahora existe
 * `recomendacion` y el bloque solo aparece cuando hay algo sin ver — un rótulo con
 * un cero no responde ninguna pregunta.
 */
export const load: PageServerLoad = async ({ locals }) => {
  const u = locals.usuario!;

  const [abiertos, leyendo, resumen, temas, terminados, recomendaciones, muro] = await Promise.all([
    prestamosAbiertos(),
    misLecturas(u.id, 'leyendo'),
    resumenCatalogo(),
    temasFrecuentes(),
    terminadosEsteAnio(u.id),
    recomendacionesPara(u.id),
    // Dentro del `Promise.all` y no después: no depende de ninguna de las otras.
    // Sin `usuarioId`, que es el muro de la casa entera y no el propio.
    actividad({ limite: MUESTRA_ACTIVIDAD, maxPorActor: MAX_POR_ACTOR })
  ]);

  // Después del Promise.all y no dentro: esta sí depende de `leyendo`, que es
  // de donde salen las ediciones que hay que consultar.
  const lector = Object.fromEntries(
    await resumenLectorPorEdicion(u.id, leyendo.map((l) => l.edicionId))
  );

  return {
    // Con el promedio de reseñas de la casa: las estrellas van en toda ficha de
    // libro, y «Leyendo ahora» es una.
    leyendo: await conPromedio(leyendo),
    lector,
    resumen,
    temas,
    terminados,
    recomendaciones,
    prestamosAbiertos: abiertos.slice(0, MUESTRA_PRESTAMOS),
    totalPrestamos: abiertos.length,
    actividad: muro.eventos
  };
};

export const actions = {
  /**
   * «Visto»: saca la recomendación del inicio sin borrar la fila.
   *
   * Vive acá y no en una ruta propia porque el botón está acá y no hay ninguna otra
   * pantalla que lo necesite. `marcarVista` comprueba que la recomendación sea de
   * quien la marca — sin eso, un id ajeno en el formulario le sacaría el aviso del
   * inicio a otra persona.
   *
   * No devuelve mensaje de éxito: que la ficha desaparezca ES la confirmación, el
   * mismo criterio que el cambio de tema.
   */
  vista: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const id = Number(datos.get('recomendacionId'));
    if (!Number.isInteger(id) || id <= 0) return fail(400, { error: m.error_recomendacion_invalida() });

    await marcarVista(locals.usuario, id);
    return { visto: true };
  }
};
