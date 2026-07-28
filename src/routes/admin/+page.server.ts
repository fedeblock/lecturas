import { error, fail } from '@sveltejs/kit';
import { edicionesSinEjemplares } from '$lib/server/admin/ediciones-huerfanas';
import { revisionesPendientesPagina } from '$lib/server/admin/revision-lista';
import { sincronizarCalibre } from '$lib/server/calibre/sync';
import { lotesReversibles, revertirLote } from '$lib/server/importacion/ejecutar';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => {
  // El link de "Admin" en la navegación solo se muestra a un rol admin, pero
  // eso no protege la ruta: cualquiera que escriba la URL a mano llega igual
  // si no hay una comprobación acá. Y esto NO protege las acciones de abajo:
  // en un POST el load no corre. Cada acción lleva su propia guarda.
  if (locals.usuario?.rol !== 'admin') error(403, 'Esta sección es solo para administradores.');

  const [primeraPagina, huerfanas, lotes] = await Promise.all([
    revisionesPendientesPagina(1),
    edicionesSinEjemplares(),
    lotesReversibles()
  ]);

  return {
    totalRevisiones: primeraPagina.total,
    huerfanas,
    lotes,
    // Se manda si está configurada o no, nunca la ruta en sí: no hay motivo
    // para publicar una ruta del sistema de ficheros del servidor en el HTML.
    calibreConfigurado: Boolean(process.env.CALIBRE_LIBRARY_PATH)
  };
};

export const actions: Actions = {
  // Sincronizar Calibre. Es una petición larga —del orden de 45 segundos con
  // los ~2000 libros de esta biblioteca— y a propósito no informa progreso:
  // montar un canal de progreso para algo que se corre un puñado de veces al
  // año es desproporcionado. La pantalla avisa de la espera.
  sincronizar: async ({ locals }) => {
    // `sincronizarCalibre` no comprueba por su cuenta quién la llama (ver el
    // docblock de $lib/server/calibre/sync.ts). Como el load no corre en un
    // POST, esta comprobación es la única guardia real de esta acción.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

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
      // El caso más probable acá es la guarda de biblioteca vacía de
      // `sincronizarCalibre`, que ya explica en español que la ruta está mal
      // o que el volumen no está montado. Se muestra tal cual.
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo sincronizar.' });
    }
  },

  // Revertir un lote de importación. La spec llama obligatoria la
  // reversibilidad, y hasta ahora deshacer un CSV mal mapeado de 3000 filas
  // pedía abrir un `node` dentro del contenedor.
  revertir: async ({ request, locals }) => {
    // `revertirLote` tampoco comprueba quién la llama (ver el docblock de
    // $lib/server/importacion/ejecutar.ts).
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

    const datos = await request.formData();
    const loteId = idPositivo(datos.get('loteId'));
    if (loteId === null) return fail(400, { error: 'Lote inválido.' });

    try {
      const { ejemplaresBorrados } = await revertirLote(loteId);
      return { revertido: { loteId, ejemplaresBorrados } };
    } catch (e) {
      // Las dos negativas de `revertirLote` —hay lecturas, o hubo un
      // préstamo— ya vienen redactadas en español para leerse tal cual. No se
      // reemplazan por un "no se pudo" genérico: el motivo es la información
      // útil.
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo revertir el lote.' });
    }
  }
};
