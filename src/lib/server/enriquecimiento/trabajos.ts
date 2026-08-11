import { and, eq, lte, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { autor, edicion, obra, obraAutor, trabajoEnriquecimiento } from '../db/schema';
import { normalizarAutor, normalizarTitulo } from '../catalogo/normalizar';
import { buscarMetadatosPorIsbn, type BuscarProveedor } from './buscar';
import { guardarPortadaExterna } from './portadas';

type ResultadoProceso = { completados: number; reintentados: number; errores: number };

/**
 * «Ahora», según la ÚNICA autoridad que vale para esta cola: la base.
 *
 * `proximo_intento` lo escribe Postgres —la columna es `timestamptz` con
 * `default now()`— y durante un tiempo se leía con un `Date` de JavaScript. Son
 * dos relojes distintos, y acá literalmente dos MÁQUINAS distintas: Postgres
 * corre dentro de la VM de Docker Desktop, que lleva su propia hora y se separa
 * de la del host —sobre todo después de suspender— hasta que alguien la corrige
 * de un salto.
 *
 * Mientras la VM va adelantada, TODO trabajo recién encolado queda invisible:
 * su `proximo_intento` es mayor que el «ahora» del host, así que la cola
 * contesta que no hay nada pendiente aunque la fila esté ahí. Se manifestó como
 * una suite que fallaba una vez cada muchas corridas, siempre en las mismas
 * cinco pruebas —las cinco que leen la cola filtrando por tiempo— y siempre
 * juntas, que es la forma de un reloj torcido y no la de una prueba frágil.
 *
 * Comparar `now()` contra la columna deja las dos puntas en el mismo reloj, y
 * la pregunta pasa a ser respondible: da igual qué hora crea que es el host.
 */
const AHORA = sql`now()`;

async function reintentar(id: number, intentos: number, ultimoError: string | null) {
  const esperaHoras = Math.min(24, Math.max(1, intentos + 1));
  await db.update(trabajoEnriquecimiento).set({
    intentos: intentos + 1,
    // La espera también se cuenta desde el reloj de la base, para que el
    // backoff no dependa de lo desviado que ande el host.
    proximoIntento: sql`now() + ${esperaHoras} * interval '1 hour'`,
    ultimoError,
    actualizado: AHORA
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
      await reintentar(trabajo.id, trabajo.intentos, error instanceof Error ? error.message : m.dom_proveedor_no_disponible());
      return 'reintentados';
    }
    if (!datos) {
      await reintentar(trabajo.id, trabajo.intentos, null);
      return 'reintentados';
    }

    const [existente] = await db.select({ id: edicion.id, obraId: edicion.obraId, fuente: edicion.fuenteMetadatos })
      .from(edicion).where(eq(edicion.isbn13, trabajo.isbn13)).limit(1);
    if (!existente || existente.fuente !== 'scan-sin-metadata') {
      await db.update(trabajoEnriquecimiento).set({ estado: 'error', ultimoError: m.dom_ficha_ya_no_minima(), actualizado: new Date() })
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
      await reintentar(trabajo.id, trabajo.intentos, error instanceof Error ? error.message : m.dom_error_actualizar_edicion());
      return 'reintentados';
    }
  }
}

/**
 * Reintenta los ISBN guardados sin ficha.
 *
 * `limite` es cuántos consulta EN ESTA LLAMADA, y sigue siendo bajo por cortesía
 * con las fuentes que se consultan: vaciar una cola de trescientos de un tirón es
 * golpearlas trescientas veces seguidas. Quien quiera vaciar la cola llama en
 * tandas: eso es lo que hace `vaciarColaEnriquecimiento`.
 *
 * `presupuestoMs` es el techo de la TANDA, y existe por lo mismo que el de la
 * cascada en `buscar.ts`: quien la llama desde una petición HTTP tiene detrás
 * un proxy que corta. El de la cascada acota UN ISBN; sin este, diez ISBN lo
 * multiplicaban por diez contra el mismo corte, y el administrador recibía un
 * 504 por un trabajo que del lado del servidor había salido bien. Se comprueba
 * ANTES de empezar cada trabajo y nunca corta uno a la mitad: lo que no entró
 * sigue pendiente y lo agarra la tanda siguiente o el cron. Sin presupuesto
 * —el cron, que no tiene proxy delante— se procesan todos.
 */
export async function procesarTrabajosEnriquecimiento(opciones: {
  limite?: number;
  buscar?: BuscarProveedor;
  presupuestoMs?: number;
  ahora?: () => number;
} = {}): Promise<ResultadoProceso> {
  const trabajos = await db.select().from(trabajoEnriquecimiento)
    .where(and(eq(trabajoEnriquecimiento.estado, 'pendiente'), lte(trabajoEnriquecimiento.proximoIntento, AHORA)))
    .limit(opciones.limite ?? 25);

  const buscar = opciones.buscar ?? buscarMetadatosPorIsbn;
  const ahora = opciones.ahora ?? Date.now;
  const limite = opciones.presupuestoMs === undefined ? null : ahora() + opciones.presupuestoMs;

  const resultado: ResultadoProceso = { completados: 0, reintentados: 0, errores: 0 };
  for (const [posicion, trabajo] of trabajos.entries()) {
    // El primero se intenta siempre: una tanda que no hace ni un trabajo no es
    // una tanda, es una petición al aire que además deja la cola igual.
    if (limite !== null && posicion > 0 && ahora() >= limite) break;
    resultado[await procesarUno(trabajo, buscar)]++;
  }
  return resultado;
}

/** Cuántos ISBN esperan datos y ya les toca reintento. Es el «hay algo sucio». */
export async function pendientesDeEnriquecer(): Promise<number> {
  const [fila] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(trabajoEnriquecimiento)
    .where(and(
      eq(trabajoEnriquecimiento.estado, 'pendiente'),
      lte(trabajoEnriquecimiento.proximoIntento, AHORA)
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
 * La pausa entre tandas no es paranoia: entre las fuentes que se consultan hay
 * una con cuota, y el trato razonable con todas es no encadenar trescientas
 * consultas sin respirar. `pausaMs` a 0 en las pruebas, que no salen a la red.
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

  if (!fila) return { estado: 'no-aplica', motivo: m.dom_edicion_no_existe() };
  if (fila.fuente !== 'scan-sin-metadata') {
    return { estado: 'no-aplica', motivo: m.dom_ficha_ya_completa() };
  }
  if (!fila.isbn13) {
    // Sin ISBN no hay a qué preguntarle: las fuentes buscan por ISBN.
    return { estado: 'no-aplica', motivo: m.dom_edicion_sin_isbn() };
  }

  const [trabajo] = await db.insert(trabajoEnriquecimiento)
    .values({ isbn13: fila.isbn13 })
    // Si ya existía, se reabre: quien aprieta el botón está pidiendo que se intente
    // AHORA, así que un `proximo_intento` a dos horas no debe bloquearlo.
    .onConflictDoUpdate({
      target: trabajoEnriquecimiento.isbn13,
      set: { estado: 'pendiente', proximoIntento: AHORA, actualizado: AHORA }
    })
    .returning();

  const donde = await procesarUno(trabajo, opciones.buscar ?? buscarMetadatosPorIsbn);
  if (donde === 'completados') return { estado: 'enriquecida' };
  if (donde === 'errores') return { estado: 'no-aplica', motivo: m.dom_ficha_ya_completa() };
  return { estado: 'sin-datos' };
}
