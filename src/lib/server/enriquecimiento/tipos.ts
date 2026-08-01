import type { LibroEntrante } from '../catalogo/resolver';

/** Datos bibliográficos que el proveedor ha convertido al contrato del catálogo. */
export type ResultadoEnriquecimiento = {
  libro: LibroEntrante;
  /** Candidata remota: todavía no es una ruta ni un fichero propio de Lecturas. */
  portadaUrl: string | null;
};

export type FetchExterno = (input: string | URL, init?: RequestInit) => Promise<Response>;

/**
 * Una sugerencia de una fuente externa. No es una edición y nunca se escribe
 * directamente en el catálogo: primero queda trazable y se revisa.
 */
export type PropuestaBibliografica = {
  titulo?: string;
  autores?: string[];
  idioma?: string;
  editorial?: string;
  anio?: number;
  paginas?: number;
  sinopsis?: string;
  tags?: string[];
};

export type ResultadoFuenteBibliografica = {
  proveedor: 'bne' | 'google-books' | 'wikidata' | 'gpt-oss';
  claveExterna: string | null;
  propuesta: PropuestaBibliografica;
  portadaUrl: string | null;
};
