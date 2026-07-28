import { fail } from '@sveltejs/kit';
import { parsearCsv, type FilaCsv } from '$lib/server/importacion/csv';
import { proponerMapeo, validarMapeo, type Mapeo } from '$lib/server/importacion/mapeo';
import {
  previsualizar, confirmarImportacion, ejemplaresDelLote
} from '$lib/server/importacion/ejecutar';
import {
  ubicacionesDelHogar, esUbicacionDelHogar, asignarUbicacionEnBloque
} from '$lib/server/ejemplares/ubicaciones';
import type { Actions, PageServerLoad } from './$types';

const MAX_BYTES = 20 * 1024 * 1024;

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Las ubicaciones se cargan en el `load` y no en la acción de confirmar
// porque el último paso —ponerle ubicación a todo el lote— las necesita
// después de un POST, y el `load` sí vuelve a correr al renderizar el
// resultado de una acción.
export const load: PageServerLoad = async ({ locals }) => ({
  ubicaciones: await ubicacionesDelHogar(locals.usuario!.hogarId)
});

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
  },

  // Paso 5: ponerle ubicación a todo el lote de una vez.
  //
  // Es el paso que la spec señala como la razón de que el importador termine
  // donde termina: después de importar 3000 libros, colocarlos de a uno es
  // inviable. Los ids de los ejemplares NO viajan por el formulario — se
  // buscan acá por `loteId`, porque 3000 ids en el DOM superarían el límite
  // de cuerpo que acepta `adapter-node`.
  ubicar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const loteId = idPositivo(datos.get('loteId'));
    const ubicacionId = idPositivo(datos.get('ubicacionId'));

    if (loteId === null || ubicacionId === null) {
      return fail(400, { error: 'Lote o ubicación inválidos.' });
    }
    if (!(await esUbicacionDelHogar(locals.usuario.hogarId, ubicacionId))) {
      return fail(400, { error: 'Esa ubicación no es de tu casa.' });
    }

    try {
      const ejemplarIds = await ejemplaresDelLote(loteId);
      // `asignarUbicacionEnBloque` ignora en silencio lo que no es del
      // usuario y devuelve cuántos movió DE VERDAD, que es lo que se muestra:
      // decir "3000 movidos" cuando movió 12 sería la clase de mentira
      // cómoda que este proyecto viene evitando.
      const movidos = await asignarUbicacionEnBloque(locals.usuario, ejemplarIds, ubicacionId);
      return { paso: 'ubicado' as const, loteId, movidos, deLote: ejemplarIds.length };
    } catch (e) {
      return fail(400, {
        error: e instanceof Error ? e.message : 'No se pudieron ubicar los ejemplares.'
      });
    }
  }
};
