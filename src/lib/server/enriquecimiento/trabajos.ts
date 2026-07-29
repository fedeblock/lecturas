import { and, eq, lte } from 'drizzle-orm';
import { db } from '../db';
import { autor, edicion, obra, obraAutor, trabajoEnriquecimiento } from '../db/schema';
import { normalizarAutor, normalizarTitulo } from '../catalogo/normalizar';
import { buscarMetadatosPorIsbn, type BuscarProveedor } from './buscar';
import { guardarPortadaExterna } from './portadas';

type ResultadoProceso = { completados: number; reintentados: number; errores: number };

async function reintentar(id: number, intentos: number, ultimoError: string | null) {
  const esperaMs = Math.min(24 * 60 * 60 * 1000, 60 * 60 * 1000 * Math.max(1, intentos + 1));
  await db.update(trabajoEnriquecimiento).set({
    intentos: intentos + 1,
    proximoIntento: new Date(Date.now() + esperaMs),
    ultimoError,
    actualizado: new Date()
  }).where(eq(trabajoEnriquecimiento.id, id));
}

/** Reintenta los ISBN guardados sin ficha. Se ejecuta con `npm run enriquecer` (cron/systemd). */
export async function procesarTrabajosEnriquecimiento(opciones: {
  limite?: number;
  buscar?: BuscarProveedor;
} = {}): Promise<ResultadoProceso> {
  const ahora = new Date();
  const trabajos = await db.select().from(trabajoEnriquecimiento)
    .where(and(eq(trabajoEnriquecimiento.estado, 'pendiente'), lte(trabajoEnriquecimiento.proximoIntento, ahora)))
    .limit(opciones.limite ?? 25);
  const buscar = opciones.buscar ?? buscarMetadatosPorIsbn;
  const resultado: ResultadoProceso = { completados: 0, reintentados: 0, errores: 0 };

  for (const trabajo of trabajos) {
    let datos;
    try {
      datos = await buscar(trabajo.isbn13);
    } catch (error) {
      await reintentar(trabajo.id, trabajo.intentos, error instanceof Error ? error.message : 'Proveedor no disponible.');
      resultado.reintentados++;
      continue;
    }
    if (!datos) {
      await reintentar(trabajo.id, trabajo.intentos, null);
      resultado.reintentados++;
      continue;
    }

    const [existente] = await db.select({ id: edicion.id, obraId: edicion.obraId, fuente: edicion.fuenteMetadatos })
      .from(edicion).where(eq(edicion.isbn13, trabajo.isbn13)).limit(1);
    if (!existente || existente.fuente !== 'scan-sin-metadata') {
      await db.update(trabajoEnriquecimiento).set({ estado: 'error', ultimoError: 'La edición ya no es una ficha mínima.', actualizado: new Date() })
        .where(eq(trabajoEnriquecimiento.id, trabajo.id));
      resultado.errores++;
      continue;
    }

    try {
      await db.transaction(async (tx) => {
        for (const [orden, nombre] of datos.libro.autores.entries()) {
          await tx.insert(autor).values({ nombre, nombreNorm: normalizarAutor(nombre) }).onConflictDoNothing();
          const [creado] = await tx.select({ id: autor.id }).from(autor).where(eq(autor.nombreNorm, normalizarAutor(nombre))).limit(1);
          if (creado) await tx.insert(obraAutor).values({ obraId: existente.obraId, autorId: creado.id, orden }).onConflictDoNothing();
        }
        await tx.update(obra).set({ tituloCanonico: datos.libro.titulo, tituloNorm: normalizarTitulo(datos.libro.titulo) })
          .where(eq(obra.id, existente.obraId));
        await tx.update(edicion).set({
          titulo: datos.libro.titulo,
          tituloNorm: normalizarTitulo(datos.libro.titulo),
          idioma: datos.libro.idioma,
          editorial: datos.libro.editorial,
          anio: datos.libro.anio,
          paginas: datos.libro.paginas,
          sinopsis: datos.libro.sinopsis,
          autoresTexto: datos.libro.autores.join(', ') || null,
          fuenteMetadatos: datos.libro.fuente,
          actualizado: new Date()
        }).where(eq(edicion.id, existente.id));
        await tx.update(trabajoEnriquecimiento).set({ estado: 'completado', ultimoError: null, actualizado: new Date() })
          .where(eq(trabajoEnriquecimiento.id, trabajo.id));
      });
      if (datos.portadaUrl) {
        try {
          const portada = await guardarPortadaExterna({ url: datos.portadaUrl, directorio: process.env.PORTADAS_EXTERNAS_CACHE_PATH ?? '.cache/portadas-externas' });
          if (portada) await db.update(edicion).set({ portadaExternaRuta: portada, actualizado: new Date() }).where(eq(edicion.id, existente.id));
        } catch {
          // El trabajo ya enriqueció los metadatos; la portada puede reintentarse manualmente.
        }
      }
      resultado.completados++;
    } catch (error) {
      await reintentar(trabajo.id, trabajo.intentos, error instanceof Error ? error.message : 'No se pudo actualizar la edición.');
      resultado.reintentados++;
    }
  }
  return resultado;
}
