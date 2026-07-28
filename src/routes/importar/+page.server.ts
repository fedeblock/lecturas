import { fail } from '@sveltejs/kit';
import { parsearCsv, type FilaCsv } from '$lib/server/importacion/csv';
import { proponerMapeo, validarMapeo, type Mapeo } from '$lib/server/importacion/mapeo';
import { previsualizar, confirmarImportacion } from '$lib/server/importacion/ejecutar';
import type { Actions } from './$types';

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Solo las columnas que el mapeo realmente usa viajan en el formulario entre
 * pasos. A 3000 filas, la fila cruda de un CSV de Goodreads (con sus ~25
 * columnas) pesa casi 1 MB en JSON — muy por encima de los 512 kB que
 * `adapter-node` acepta por defecto en un body entrante (Task 16 puede
 * necesitar subir `BODY_SIZE_LIMIT`, pero esto reduce el problema en vez de
 * delegarlo entero al despliegue).
 */
function soloColumnasMapeadas(filas: FilaCsv[], mapeo: Mapeo): FilaCsv[] {
  const columnas = Object.entries(mapeo)
    .filter(([, destino]) => destino !== 'ignorar')
    .map(([columna]) => columna);

  return filas.map((fila) => {
    const recortada: FilaCsv = {};
    for (const c of columnas) if (c in fila) recortada[c] = fila[c];
    return recortada;
  });
}

/**
 * Si el usuario reasigna en la pantalla de mapeo una columna que ya se
 * recortó en el paso anterior, esa columna no está en `filas`: en vez de que
 * `aLibroEntrante` la lea como vacía en silencio, se detecta acá y se pide
 * volver a subir el fichero.
 */
function columnasFaltantes(filas: FilaCsv[], mapeo: Mapeo): string[] {
  if (filas.length === 0) return [];
  const disponibles = new Set(Object.keys(filas[0]));
  return Object.entries(mapeo)
    .filter(([, destino]) => destino !== 'ignorar')
    .map(([columna]) => columna)
    .filter((columna) => !disponibles.has(columna));
}

export const actions: Actions = {
  // Paso 1 y 2: subir el fichero y proponer el mapeo.
  subir: async ({ request }) => {
    const datos = await request.formData();
    const archivo = datos.get('archivo');
    if (!(archivo instanceof File) || archivo.size === 0) {
      return fail(400, { error: 'Elegí un fichero CSV.' });
    }
    if (archivo.size > MAX_BYTES) {
      return fail(400, { error: 'El fichero supera los 20 MB.' });
    }

    const { cabeceras, filas } = parsearCsv(await archivo.text());
    if (filas.length === 0) return fail(400, { error: 'El fichero no tiene filas.' });

    const mapeo = proponerMapeo(cabeceras);

    return {
      paso: 'mapear' as const,
      nombreArchivo: archivo.name,
      cabeceras,
      mapeo,
      filas: soloColumnasMapeadas(filas, mapeo)
    };
  },

  // Paso 3: previsualizar sin escribir nada.
  previsualizar: async ({ request }) => {
    const datos = await request.formData();
    const nombreArchivo = String(datos.get('nombreArchivo'));
    const cabeceras = JSON.parse(String(datos.get('cabeceras'))) as string[];
    const filas = JSON.parse(String(datos.get('filas'))) as FilaCsv[];
    const mapeo = JSON.parse(String(datos.get('mapeo'))) as Mapeo;

    const validacion = validarMapeo(mapeo);
    if (!validacion.valido) {
      return fail(400, {
        paso: 'mapear' as const,
        errores: validacion.errores,
        nombreArchivo,
        cabeceras,
        mapeo,
        filas
      });
    }

    const faltantes = columnasFaltantes(filas, mapeo);
    if (faltantes.length > 0) {
      return fail(400, {
        paso: 'mapear' as const,
        errores: [`Volvé a subir el fichero: ya no tenemos los datos de ${faltantes.join(', ')}.`],
        nombreArchivo,
        cabeceras,
        mapeo,
        filas
      });
    }

    return {
      paso: 'confirmar' as const,
      nombreArchivo,
      mapeo,
      filas: soloColumnasMapeadas(filas, mapeo),
      previsualizacion: await previsualizar(filas, mapeo)
    };
  },

  // Paso 4: escribir, etiquetado con un lote reversible.
  confirmar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const nombreArchivo = String(datos.get('nombreArchivo'));
    const filas = JSON.parse(String(datos.get('filas'))) as FilaCsv[];
    const mapeo = JSON.parse(String(datos.get('mapeo'))) as Mapeo;

    const faltantes = columnasFaltantes(filas, mapeo);
    if (faltantes.length > 0) {
      return fail(400, { error: 'El mapeo ya no coincide con los datos: volvé a subir el fichero.' });
    }

    const { loteId, resumen } = await confirmarImportacion({
      usuarioId: locals.usuario.id,
      nombreArchivo,
      origen: 'csv',
      filas,
      mapeo
    });

    return { paso: 'hecho' as const, loteId, resumen };
  }
};
