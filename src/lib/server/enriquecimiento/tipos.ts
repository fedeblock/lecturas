import type { LibroEntrante } from '../catalogo/resolver';

/** Datos bibliográficos que el proveedor ha convertido al contrato del catálogo. */
export type ResultadoEnriquecimiento = {
  libro: LibroEntrante;
  /** Candidata remota: todavía no es una ruta ni un fichero propio de Lecturas. */
  portadaUrl: string | null;
};

export type FetchExterno = (input: string | URL, init?: RequestInit) => Promise<Response>;
