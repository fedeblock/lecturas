import { buscarGoodreadsPorIsbn } from './goodreads-escaneo';
import { buscarGoogleBooksEscaneoPorIsbn } from './google-books';
import { buscarInventairePorIsbn } from './inventaire';
import { buscarOpenLibraryPorIsbn } from './open-library';
import type { ResultadoEnriquecimiento } from './tipos';

export type BuscarProveedor = (isbn: string) => Promise<ResultadoEnriquecimiento | null>;

export type ProveedoresDeEscaneo = {
  openLibrary?: BuscarProveedor;
  inventaire?: BuscarProveedor;
  googleBooks?: BuscarProveedor;
  goodreads?: BuscarProveedor;
  /** El reloj de la cascada. Se inyecta para probar la fecha límite sin esperas. */
  ahora?: () => number;
};

/**
 * Lo que la cascada entera puede tardar antes de rendirse.
 *
 * El número sale de afuera, no de acá: la instalación vive detrás de Nginx
 * Proxy Manager, que corta la petición a los 60 s (ver `docs/roadmap.md`), y
 * `consultar` de `/escanear` es un POST síncrono. Sin tope, sumando los cuatro
 * adaptadores —y el tramo de Goodreads son hasta TRES peticiones encadenadas de
 * 10 s— el peor caso son 60 s justos: quien escanea vería un error del proxy en
 * vez de la pantalla «sin datos».
 */
const PRESUPUESTO_CASCADA_MS = 25_000;

/**
 * Ordena los proveedores. Cada adaptador queda aislado, por lo que sumar o
 * retirar una fuente no afecta al alta ni al modelo del catálogo.
 *
 * El orden es de más a menos abierto y de más a menos completo: Open Library e
 * Inventaire son bases libres; Google Books contesta a casi todo pero es una
 * API de terceros con cuota; Goodreads va último porque de él solo salen
 * título, autor y portada.
 *
 * Es secuencial a propósito. En paralelo se consultarían cuatro servicios para
 * quedarse con uno, y las tres respuestas sobrantes serían peticiones al aire
 * en el paso que más se repite de la aplicación.
 *
 * Encima de los timeouts de cada adaptador hay un presupuesto de tiempo para la
 * cascada entera, que empieza a contar acá y no por proveedor. Agotado, se
 * devuelve `null` sin preguntar a los que queden: `null` ya significa «ninguna
 * fuente lo tiene», y el llamador sigue con la edición mínima y su trabajo en
 * la cola sin enterarse de por qué.
 */
export async function buscarMetadatosPorIsbn(
  isbn: string,
  proveedores: ProveedoresDeEscaneo = {}
): Promise<ResultadoEnriquecimiento | null> {
  const cascada: BuscarProveedor[] = [
    proveedores.openLibrary ?? buscarOpenLibraryPorIsbn,
    proveedores.inventaire ?? buscarInventairePorIsbn,
    proveedores.googleBooks ?? buscarGoogleBooksEscaneoPorIsbn,
    proveedores.goodreads ?? buscarGoodreadsPorIsbn
  ];

  const ahora = proveedores.ahora ?? Date.now;
  const limite = ahora() + PRESUPUESTO_CASCADA_MS;

  for (const [posicion, buscar] of cascada.entries()) {
    // Se comprueba ANTES de cada salto, y al que ya está en vuelo no se lo
    // aborta: cortarlo exigiría propagar un `AbortSignal` por cuatro adaptadores
    // de firmas distintas, y lo que se gana no lo paga. Comprobando acá, el
    // techo real es el presupuesto más lo que tarde el proveedor en curso —30 s
    // como mucho, el tramo de Goodreads—, o sea 55 s, por debajo del corte del
    // proxy. Eso es lo que hay que conservar si alguno de los dos números cambia.
    //
    // Al primero se le pregunta siempre. Con el presupuesto agotado antes de
    // empezar —hoy imposible, pero no conviene depender de eso— rendirse sin
    // consultar a nadie sería peor que consultar una vez.
    if (posicion > 0 && ahora() >= limite) break;

    try {
      const resultado = await buscar(isbn);
      if (resultado) return resultado;
    } catch {
      // Una fuente indisponible no debe impedir consultar la siguiente.
    }
  }

  return null;
}
