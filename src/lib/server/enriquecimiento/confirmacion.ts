import { normalizarIsbn } from '../catalogo/normalizar';
import type { LibroEntrante } from '../catalogo/resolver';
import { esUrlPortadaExternaPermitida } from './portadas';
import type { ResultadoEnriquecimiento } from './tipos';

function texto(valor: unknown, limite = 2_000): string | null {
  return typeof valor === 'string' && valor.trim() && valor.length <= limite ? valor.trim() : null;
}

function opcionalTexto(valor: unknown, limite?: number): string | null {
  return valor === null || valor === undefined ? null : texto(valor, limite);
}

function enteroOpcional(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0 ? valor : null;
}

/**
 * Reconstruye sólo los campos bibliográficos inocuos que volvieron desde la
 * previsualización. Si falta o fue alterado, la acción volverá a consultar los
 * proveedores; nunca se usa para identidad ni permisos.
 */
export function resultadoDeConfirmacion(serializado: string | null, isbnEsperado: string): ResultadoEnriquecimiento | null {
  if (!serializado) return null;
  try {
    const valor = JSON.parse(serializado) as { libro?: Partial<LibroEntrante>; portadaUrl?: unknown };
    const libro = valor.libro;
    const isbn = normalizarIsbn(libro?.isbn);
    const titulo = texto(libro?.titulo);
    if (!libro || isbn !== isbnEsperado || !titulo) return null;

    const autores = Array.isArray(libro.autores)
      ? libro.autores.map((autor) => texto(autor, 300)).filter((autor): autor is string => autor !== null).slice(0, 20)
      : [];
    const idioma = texto(libro.idioma, 3);
    const fuente = texto(libro.fuente, 100);
    if (!idioma || !/^[a-z]{3}$/.test(idioma) || !fuente) return null;

    const portadaUrl = texto(valor.portadaUrl);
    return {
      libro: {
        titulo,
        autores,
        idioma,
        isbn,
        editorial: opcionalTexto(libro.editorial, 500),
        anio: enteroOpcional(libro.anio),
        paginas: enteroOpcional(libro.paginas),
        sinopsis: opcionalTexto(libro.sinopsis),
        fuente
      },
      portadaUrl: portadaUrl && esUrlPortadaExternaPermitida(portadaUrl) ? portadaUrl : null
    };
  } catch {
    return null;
  }
}
