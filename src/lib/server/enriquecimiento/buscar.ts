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
};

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

  for (const buscar of cascada) {
    try {
      const resultado = await buscar(isbn);
      if (resultado) return resultado;
    } catch {
      // Una fuente indisponible no debe impedir consultar la siguiente.
    }
  }

  return null;
}
