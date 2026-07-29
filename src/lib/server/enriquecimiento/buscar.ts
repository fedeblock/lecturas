import { buscarInventairePorIsbn } from './inventaire';
import { buscarOpenLibraryPorIsbn } from './open-library';
import type { ResultadoEnriquecimiento } from './tipos';

export type BuscarProveedor = (isbn: string) => Promise<ResultadoEnriquecimiento | null>;

/**
 * Ordena los proveedores abiertos. Cada adaptador queda aislado, por lo que
 * sumar o retirar una fuente no afecta al alta ni al modelo del catálogo.
 */
export async function buscarMetadatosPorIsbn(
  isbn: string,
  proveedores: { openLibrary?: BuscarProveedor; inventaire?: BuscarProveedor } = {}
): Promise<ResultadoEnriquecimiento | null> {
  const openLibrary = proveedores.openLibrary ?? buscarOpenLibraryPorIsbn;
  const inventaire = proveedores.inventaire ?? buscarInventairePorIsbn;

  try {
    const resultado = await openLibrary(isbn);
    if (resultado) return resultado;
  } catch {
    // Una fuente indisponible no debe impedir consultar la siguiente.
  }

  try {
    return await inventaire(isbn);
  } catch {
    return null;
  }
}
