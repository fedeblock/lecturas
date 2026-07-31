import { and, eq, lte, sql } from 'drizzle-orm';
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

type Trabajo = typeof trabajoEnriquecimiento.$inferSelect;

/**
 * Un trabajo, de principio a fin. Devuelve en qué contador cae.
 *
 * Sale del bucle a su propia función porque hay TRES formas de disparar esto y las
 * tres tienen que hacer exactamente lo mismo: el cron nocturno, el botón del
 * administrador y «Buscar los datos» en la ficha de un libro. Duplicar esta
 * transacción en tres sitios era garantía de que uno de los tres se quedara viejo.
 */
async function procesarUno(trabajo: Trabajo, buscar: BuscarProveedor): Promise<keyof ResultadoProceso> {
  {
    let datos;
    try {
      datos = await buscar(trabajo.isbn13);
    } catch (error) {
      await reintentar(trabajo.id, trabajo.intentos, error instanceof Error ? error.message : 'Proveedor no disponible.');
      return 'reintentados';
    }
    if (!datos) {
      await reintentar(trabajo.id, trabajo.intentos, null);
      return 'reintentados';
    }

    const [existente] = await db.select({ id: edicion.id, obraId: edicion.obraId, fuente: edicion.fuenteMetadatos })
      .from(edicion).where(eq(edicion.isbn13, trabajo.isbn13)).limit(1);
    if (!existente || existente.fuente !== 'scan-sin-metadata') {
      await db.update(trabajoEnriquecimiento).set({ estado: 'error', ultimoError: 'La edición ya no es una ficha mínima.', actualizado: new Date() })
        .where(eq(trabajoEnriquecimiento.id, trabajo.id));
      return 'errores';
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
      return 'completados';
    } catch (error) {
      await reintentar(trabajo.id, trabajo.intentos, error instanceof Error ? error.message : 'No se pudo actualizar la edición.');
      return 'reintentados';
    }
  }
}

/**
 * Reintenta los ISBN guardados sin ficha.
 *
 * `limite` es cuántos consulta EN ESTA LLAMADA, y sigue siendo bajo por cortesía
 * con los proveedores: son dos servicios públicos y gratuitos —Open Library e
 * Inventaire— y vaciar una cola de trescientos de un tirón es golpearlos
 * trescientas veces seguidas. Quien quiera vaciar la cola llama en tandas: eso es
 * lo que hace `vaciarColaEnriquecimiento`.
 */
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
  for (const trabajo of trabajos) resultado[await procesarUno(trabajo, buscar)]++;
  return resultado;
}

/** Cuántos ISBN esperan datos y ya les toca reintento. Es el «hay algo sucio». */
export async function pendientesDeEnriquecer(): Promise<number> {
  const [fila] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(trabajoEnriquecimiento)
    .where(and(
      eq(trabajoEnriquecimiento.estado, 'pendiente'),
      lte(trabajoEnriquecimiento.proximoIntento, new Date())
    ));
  return fila?.n ?? 0;
}

/**
 * Vacía la cola en TANDAS, con una pausa entre una y otra.
 *
 * Es lo que corre el cron nocturno. Sin esto, una corrida hacía 25 y paraba: una
 * cola de trescientos —lo que deja una sesión de escaneo larga— habría tardado doce
 * noches en vaciarse, y nadie iba a notar por qué.
 *
 * La pausa entre tandas no es paranoia: los proveedores son dos servicios públicos
 * y gratuitos, y el trato razonable con ellos es no encadenar trescientas consultas
 * sin respirar. `pausaMs` a 0 en las pruebas, que no salen a la red.
 *
 * `tandasMax` es un tope y no una expectativa: si algo hiciera que la cola no
 * bajara nunca —un proveedor devolviendo siempre lo mismo, un trabajo que se
 * reencola solo— esto termina igual en vez de girar toda la noche. Cuando se corta
 * por el tope, lo DICE: `quedaronPendientes` no es cero y el cron lo registra.
 */
export async function vaciarColaEnriquecimiento(opciones: {
  porTanda?: number;
  tandasMax?: number;
  pausaMs?: number;
  buscar?: BuscarProveedor;
} = {}): Promise<ResultadoProceso & { tandas: number; quedaronPendientes: number }> {
  const porTanda = opciones.porTanda ?? 25;
  const tandasMax = opciones.tandasMax ?? 40;
  const pausaMs = opciones.pausaMs ?? 2000;

  const total: ResultadoProceso & { tandas: number; quedaronPendientes: number } = {
    completados: 0, reintentados: 0, errores: 0, tandas: 0, quedaronPendientes: 0
  };

  for (let i = 0; i < tandasMax; i++) {
    // La comprobación va PRIMERO: con la cola vacía —el caso normal cualquier
    // noche— esto es una sola consulta y vuelve. El cron no tiene que preguntarse
    // si hay algo que hacer, lo pregunta esto.
    if (await pendientesDeEnriquecer() === 0) break;

    const tanda = await procesarTrabajosEnriquecimiento({ limite: porTanda, buscar: opciones.buscar });
    total.completados += tanda.completados;
    total.reintentados += tanda.reintentados;
    total.errores += tanda.errores;
    total.tandas++;

    // Una tanda que no completó ni un trabajo significa que todo lo que quedaba se
    // reencoló para más tarde: seguir insistiendo esta noche no va a cambiar nada.
    if (tanda.completados === 0) break;
    if (pausaMs > 0) await new Promise((listo) => setTimeout(listo, pausaMs));
  }

  total.quedaronPendientes = await pendientesDeEnriquecer();
  return total;
}

/**
 * Enriquece UNA edición, ahora, desde su ficha.
 *
 * Existe porque quien está mirando un libro sin datos no tiene por qué esperar al
 * cron de la noche: ve el hueco, aprieta, y en un segundo tiene la ficha. Es el
 * mismo camino que el cron —`procesarUno`— así que el resultado es idéntico.
 *
 * Si no hay trabajo encolado para ese ISBN, lo CREA: la edición pudo quedar mínima
 * antes de que existiera la cola, o su trabajo pudo cerrarse con error. Lo que no
 * hace es tocar una edición que ya tiene datos de un proveedor — eso lo comprueba
 * `procesarUno`, y devolver «no era una ficha mínima» es la respuesta correcta.
 */
export async function enriquecerEdicion(
  edicionId: number,
  opciones: { buscar?: BuscarProveedor } = {}
): Promise<{ estado: 'enriquecida' | 'sin-datos' | 'no-aplica'; motivo?: string }> {
  const [fila] = await db
    .select({ isbn13: edicion.isbn13, fuente: edicion.fuenteMetadatos })
    .from(edicion).where(eq(edicion.id, edicionId)).limit(1);

  if (!fila) return { estado: 'no-aplica', motivo: 'No existe esa edición.' };
  if (fila.fuente !== 'scan-sin-metadata') {
    return { estado: 'no-aplica', motivo: 'Esta ficha ya tiene datos.' };
  }
  if (!fila.isbn13) {
    // Sin ISBN no hay a qué preguntarle: los dos proveedores buscan por ISBN.
    return { estado: 'no-aplica', motivo: 'Esta edición no tiene ISBN para buscar.' };
  }

  const [trabajo] = await db.insert(trabajoEnriquecimiento)
    .values({ isbn13: fila.isbn13 })
    // Si ya existía, se reabre: quien aprieta el botón está pidiendo que se intente
    // AHORA, así que un `proximo_intento` a dos horas no debe bloquearlo.
    .onConflictDoUpdate({
      target: trabajoEnriquecimiento.isbn13,
      set: { estado: 'pendiente', proximoIntento: new Date(), actualizado: new Date() }
    })
    .returning();

  const donde = await procesarUno(trabajo, opciones.buscar ?? buscarMetadatosPorIsbn);
  if (donde === 'completados') return { estado: 'enriquecida' };
  if (donde === 'errores') return { estado: 'no-aplica', motivo: 'Esta ficha ya tiene datos.' };
  return { estado: 'sin-datos' };
}
