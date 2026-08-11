import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { edicionesSinEjemplares } from '$lib/server/admin/ediciones-huerfanas';
import { sincronizarCalibre } from '$lib/server/calibre/sync';
import { lotesReversibles, revertirLote } from '$lib/server/importacion/ejecutar';
import {
  pendientesDeEnriquecer, procesarTrabajosEnriquecimiento
} from '$lib/server/enriquecimiento/trabajos';
import {
  aplicarCamposPropuesta,
  propuestasPendientes,
  rechazarPropuesta
} from '$lib/server/enriquecimiento/propuestas';
import { pendientesIndexacionSemantica } from '$lib/server/busqueda/cola-indexacion';
import { crearClienteOpenRouter } from '$lib/server/busqueda/openrouter-embeddings';
import { procesarIndexacionPendiente } from '$lib/server/busqueda/procesador-indexacion';
import { tandaValida } from '$lib/tanda-indexacion';
import type { Actions, PageServerLoad } from './$types';

/**
 * Las operaciones de mantenimiento del catálogo.
 *
 * Estaban en `/admin`, debajo del índice: para llegar a la tabla de ediciones
 * huérfanas había que pasar de largo un botón que tarda 45 segundos y bloquea la
 * petición. Acá tienen su pantalla, y el índice queda como índice.
 */

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un campo
// ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => {
  // Esto NO protege las acciones de abajo: en un POST el load no corre. Cada
  // acción lleva su propia guarda.
  if (locals.usuario?.rol !== 'admin') error(403, m.error_solo_admin());

  const [huerfanas, lotes, sinDatos, propuestas, pendientesSemantica] = await Promise.all([
    edicionesSinEjemplares(),
    lotesReversibles(),
    pendientesDeEnriquecer(),
    propuestasPendientes(),
    pendientesIndexacionSemantica()
  ]);

  return {
    huerfanas,
    lotes,
    propuestas,
    // Cuántos ISBN esperan datos de un proveedor. Es lo que decide si esta pantalla
    // ofrece el botón: sin cola, no hay nada que buscar y el botón sería un adorno.
    sinDatos,
    pendientesSemantica,
    // Se manda si está configurada o no, nunca la ruta en sí: no hay motivo para
    // publicar una ruta del sistema de ficheros del servidor en el HTML.
    calibreConfigurado: Boolean(process.env.CALIBRE_LIBRARY_PATH)
  };
};

export const actions: Actions = {
  indexarSemantica: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const cuantas = tandaValida((await request.formData()).get('cuantas'));

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return fail(400, {
        error: 'Falta OPENROUTER_API_KEY en el entorno: no se puede actualizar el índice semántico.'
      });
    }

    try {
      const informe = await procesarIndexacionPendiente({
        cliente: crearClienteOpenRouter({
          apiKey,
          modelo: 'openai/text-embedding-3-small'
        }),
        limite: cuantas,
        /*
          El plazo de reserva crece con la tanda.

          `reclamarTrabajosIndexacion` reserva por 5 minutos por defecto. Una
          tanda que tarde más que eso deja que otro proceso —el cron, que corre
          cada 10 minutos— se lleve trabajos que esta corrida todavía está
          haciendo: no corrompe nada, porque el guardado es idempotente por
          huella, pero se paga dos veces el mismo embedding.

          Dos segundos por edición sale de medirlo: una tanda de 10 tardó 1,4 s,
          o sea 0,14 s por edición con la mayoría de fragmentos sin cambios. El
          peor caso —cuatro fragmentos nuevos por edición— ronda 1,1 s. Dos
          segundos deja margen de sobra y sigue siendo un número, no una
          esperanza.
        */
        leaseMs: Math.max(5 * 60_000, cuantas * 2_000)
      });
      return {
        indexacionSemantica: {
          ...informe,
          quedan: await pendientesIndexacionSemantica()
        }
      };
    } catch (e) {
      return fail(500, {
        error: e instanceof Error ? e.message : m.ruta_error_indice_semantico()
      });
    }
  },

  rechazarPropuesta: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });
    const propuestaId = idPositivo((await request.formData()).get('propuestaId'));
    if (propuestaId === null) return fail(400, { error: m.error_propuesta_invalida() });
    try {
      await rechazarPropuesta(propuestaId);
      return { propuestaRechazada: propuestaId };
    } catch (e) {
      return fail(400, {
        error: e instanceof Error ? e.message : m.ruta_error_rechazar_propuesta()
      });
    }
  },

  aplicarPropuesta: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const propuestaId = idPositivo(datos.get('propuestaId'));
    const campos = datos.getAll('campo').map(String).filter((campo) =>
      ['titulo', 'idioma', 'editorial', 'anio', 'paginas', 'sinopsis', 'tags'].includes(campo)
    ) as Array<'titulo' | 'idioma' | 'editorial' | 'anio' | 'paginas' | 'sinopsis' | 'tags'>;

    if (propuestaId === null || campos.length === 0) {
      return fail(400, { error: m.ruta_elegi_campo() });
    }

    try {
      await aplicarCamposPropuesta(propuestaId, campos);
      return { propuestaAplicada: propuestaId };
    } catch (e) {
      return fail(400, {
        error: e instanceof Error ? e.message : m.ruta_error_aplicar_propuesta()
      });
    }
  },

  // Sincronizar Calibre. Es una petición larga —del orden de 45 segundos con los
  // ~2000 libros de esta biblioteca, y de 4m20s en el servidor— y a propósito no
  // informa progreso: montar un canal de progreso para algo que se corre un
  // puñado de veces al año es desproporcionado. La pantalla avisa de la espera.
  /**
   * Buscar los datos que faltan, en una tanda.
   *
   * UNA TANDA y no la cola entera: cada trabajo recorre la cascada de fuentes
   * bibliográficas, así que trescientos serían trescientas cascadas encadenadas
   * dentro de una petición HTTP. Diez tardan lo que tarden las fuentes, y lo
   * que las hace tardar NO es que el libro sea raro: un ISBN que no conoce
   * nadie cuesta lo mismo que uno conocido si las cuatro contestan «no lo
   * tengo» enseguida. Lo que cuesta es una fuente LENTA —caída, estrangulada,
   * respondiendo al límite—, y ahí cada trabajo puede irse hasta el presupuesto
   * que `buscar.ts` fija en 25 segundos, con lo que una tanda entera se va a
   * minutos. La pantalla dice cuántos quedan y el botón se puede volver a
   * apretar. La cola completa la vacía el cron de la noche, que sí puede
   * tomarse su tiempo y hace pausas entre tandas.
   */
  enriquecer: async ({ locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    try {
      // 40 s deja margen bajo el corte de 60 s del proxy para el trabajo que
      // ya esté en vuelo cuando se agote: el presupuesto se comprueba antes de
      // empezar cada uno, no corta ninguno a la mitad.
      const tanda = await procesarTrabajosEnriquecimiento({ limite: 10, presupuestoMs: 40_000 });
      return { enriquecimiento: { ...tanda, quedan: await pendientesDeEnriquecer() } };
    } catch (e) {
      return fail(500, {
        error: e instanceof Error ? e.message : m.ruta_error_enriquecer()
      });
    }
  },

  sincronizar: async ({ locals }) => {
    // `sincronizarCalibre` no comprueba por su cuenta quién la llama (ver el
    // docblock de $lib/server/calibre/sync.ts). Como el load no corre en un POST,
    // esta comprobación es la única guarda real de esta acción.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const rutaLibreria = process.env.CALIBRE_LIBRARY_PATH;
    if (!rutaLibreria) {
      return fail(400, {
        error: 'Falta CALIBRE_LIBRARY_PATH en el entorno: no sé dónde está la biblioteca de Calibre.'
      });
    }

    try {
      const resumen = await sincronizarCalibre({ rutaLibreria, propietarioId: locals.usuario.id });
      return { resumen };
    } catch (e) {
      // El caso más probable es la guarda de biblioteca vacía de
      // `sincronizarCalibre`, que ya explica en español que la ruta está mal o
      // que el volumen no está montado. Se muestra tal cual.
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_sincronizar() });
    }
  },

  // Revertir un lote de importación. La spec llama obligatoria la
  // reversibilidad, y deshacer un CSV mal mapeado de 3000 filas pedía abrir un
  // `node` dentro del contenedor.
  revertir: async ({ request, locals }) => {
    // `revertirLote` tampoco comprueba quién la llama (ver el docblock de
    // $lib/server/importacion/ejecutar.ts).
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const loteId = idPositivo(datos.get('loteId'));
    if (loteId === null) return fail(400, { error: m.error_lote_invalido() });

    try {
      const { ejemplaresBorrados } = await revertirLote(loteId);
      return { revertido: { loteId, ejemplaresBorrados } };
    } catch (e) {
      // Las dos negativas de `revertirLote` —hay lecturas, o hubo un préstamo—
      // ya vienen redactadas en español para leerse tal cual. No se reemplazan
      // por un «no se pudo» genérico: el motivo es la información útil.
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_revertir_lote() });
    }
  }
};
