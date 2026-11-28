import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { analizarDonde } from '$lib/localizaciones';
import { m } from '$lib/paraglide/messages.js';
import {
  inicialesDeTitulo, inicialesDeAutor, inicialesDeEditorial,
  autoresPorInicial, editorialesPorInicial, etiquetasPorFrecuencia,
  aniosPorDecada, idiomasPorFrecuencia, localizacionesConSitios,
  formatos, nombreDeFormato, type EntradaIndice, type Pagina, type CampoFiltro, type Filtro
} from './consultas';

/**
 * Lo que recibe el índice de una faceta: la inicial abierta si la tiene, y los
 * filtros que YA están puestos.
 *
 * Los filtros que llegan acá son los de las OTRAS facetas, nunca el propio:
 * contar la etiqueta sobre un conjunto que ya está filtrado por esa misma
 * etiqueta colapsaría el índice a una sola entrada. La ruta es la que los
 * separa; acá solo se aplican.
 */
export type OpcionesIndice = { inicial?: string; filtros?: Filtro[] } & Pagina;

export type ClaveFaceta =
  | 'titulo' | 'autor' | 'etiqueta' | 'editorial' | 'anio' | 'idioma' | 'localizacion' | 'formato';

/**
 * El contrato que cumplen las ocho facetas. Las rutas hablan solo con esto:
 * no saben qué es una etiqueta ni que la editorial es texto libre. Agregar
 * «Serie» más adelante es una entrada más acá, no una ruta más.
 */
export type Faceta = {
  clave: ClaveFaceta;
  /**
   * Cómo se lee en el hub: «Por autor».
   *
   * LOS TRES CAMPOS DE TEXTO SON GETTERS, no cadenas guardadas, y eso importa
   * más de lo que parece. `FACETAS` es una constante de módulo: se evalúa una
   * sola vez, cuando el primer pedido importa este archivo. Con el texto puesto
   * ahí, el idioma de ese primer pedido quedaría congelado para todos los
   * demás, y el fallo sería intermitente, dependiente del orden de arranque del
   * servidor y no reproducible en desarrollo.
   *
   * Con getters, cada acceso resuelve el mensaje en el idioma del pedido en
   * curso. El tipo sigue siendo `string`, así que ni `pantalla.ts` ni las rutas
   * ni `DatosExplorar` se enteran: `f.rotuloCorto` se escribe igual que antes.
   */
  readonly rotulo: string;
  /** Cómo se lee como título de su índice: «Autor». Getter, ver `rotulo`. */
  readonly rotuloCorto: string;
  /**
   * El plural, escrito a mano en cada idioma. No se deriva pegándole una «s» al
   * rótulo: eso da «autors» y «editorials». El castellano no tiene una regla que
   * un `+ 's'` cubra —y el inglés tampoco del todo—, y esto es texto que se le
   * muestra a una persona. Getter, ver `rotulo`.
   */
  readonly plural: string;
  /** Si su índice se navega con la fila de letras A-Z. */
  porInicial: boolean;
  /** El campo con el que `edicionesPor` filtra. */
  campo: CampoFiltro;
  total(): Promise<number>;
  /** La fila A-Z, con las cifras contadas contra los filtros ya puestos. */
  iniciales(filtros?: Filtro[]): Promise<EntradaIndice[]>;
  indice(o?: OpcionesIndice): Promise<EntradaIndice[]>;
  /** El nombre legible de un valor, o null si no existe: eso es un 404. */
  nombreDe(valor: string): Promise<string | null>;
  /**
   * Lo mismo para MUCHOS valores de una vez, cuando resolverlos juntos cuesta
   * menos que uno por uno. Opcional: sin esto se llama `nombreDe` en paralelo.
   *
   * Existe por «título», cuyo `nombreDe` corre una agregación `GROUP BY` sobre
   * `edicion` entera para devolver una letra. Con `?titulo=a&titulo=b&…` eso eran
   * tantas agregaciones de tabla completa como valores trajera la URL; ahora es
   * una, y las letras se buscan en su resultado.
   */
  nombresDe?(valores: string[]): Promise<(string | null)[]>;
};

async function unaCifra(consulta: SQL): Promise<number> {
  const filas = await db.execute(consulta);
  return Number(filas[0]?.n ?? 0);
}

/** El id existe y tiene la forma de un serial de Postgres (empiezan en 1). */
function idValido(valor: string): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const SIN_ENTRADAS = async (): Promise<EntradaIndice[]> => [];

export const FACETAS: Faceta[] = [
  {
    clave: 'titulo',
    get rotulo() { return m.faceta_titulo_largo(); },
    get rotuloCorto() { return m.faceta_titulo_corto(); },
    get plural() { return m.faceta_titulo_plural(); },
    porInicial: true,
    campo: 'inicialTitulo',
    total: () => unaCifra(sql`select count(*) as n from edicion`),
    iniciales: inicialesDeTitulo,
    // La fila de letras ES el índice de títulos: no hay un nivel intermedio
    // entre «la T» y los libros que empiezan con T.
    indice: SIN_ENTRADAS,
    nombreDe: async (valor) => {
      const iniciales = await inicialesDeTitulo();
      return iniciales.find((i) => i.valor === valor)?.etiqueta ?? null;
    },
    nombresDe: async (valores) => {
      const iniciales = await inicialesDeTitulo();
      return valores.map((v) => iniciales.find((i) => i.valor === v)?.etiqueta ?? null);
    }
  },
  {
    clave: 'autor',
    get rotulo() { return m.faceta_autor_largo(); },
    get rotuloCorto() { return m.faceta_autor_corto(); },
    get plural() { return m.faceta_autor_plural(); },
    porInicial: true,
    campo: 'autor',
    total: () => unaCifra(sql`
      select count(distinct a.id) as n from autor a join obra_autor oa on oa.autor_id = a.id
    `),
    iniciales: inicialesDeAutor,
    indice: (o = {}) =>
      o.inicial ? autoresPorInicial(o.inicial, o.filtros ?? [], o) : Promise.resolve([]),
    nombreDe: async (valor) => {
      const id = idValido(valor);
      if (id === null) return null;
      const filas = await db.execute(sql`select nombre from autor where id = ${id} limit 1`);
      return filas[0] ? String(filas[0].nombre) : null;
    }
  },
  {
    clave: 'etiqueta',
    get rotulo() { return m.faceta_etiqueta_largo(); },
    get rotuloCorto() { return m.faceta_etiqueta_corto(); },
    get plural() { return m.faceta_etiqueta_plural(); },
    porInicial: false,
    campo: 'etiqueta',
    total: () => unaCifra(sql`
      select count(distinct t.id) as n from tag t join edicion_tag et on et.tag_id = t.id
    `),
    iniciales: SIN_ENTRADAS,
    indice: (o = {}) => etiquetasPorFrecuencia(o.filtros ?? [], o),
    nombreDe: async (valor) => {
      const id = idValido(valor);
      if (id === null) return null;
      const filas = await db.execute(sql`select nombre from tag where id = ${id} limit 1`);
      return filas[0] ? String(filas[0].nombre) : null;
    }
  },
  {
    clave: 'editorial',
    get rotulo() { return m.faceta_editorial_largo(); },
    get rotuloCorto() { return m.faceta_editorial_corto(); },
    get plural() { return m.faceta_editorial_plural(); },
    porInicial: true,
    campo: 'editorial',
    total: () => unaCifra(sql`
      select count(distinct editorial) as n from edicion where editorial is not null and editorial <> ''
    `),
    iniciales: inicialesDeEditorial,
    indice: (o = {}) =>
      o.inicial ? editorialesPorInicial(o.inicial, o.filtros ?? [], o) : Promise.resolve([]),
    // La editorial es texto libre, sin tabla: el valor de la URL ES el nombre.
    // Se confirma que exista alguna edición con ese nombre exacto, para que
    // una editorial inventada dé 404 y no una lista vacía.
    nombreDe: async (valor) => {
      const filas = await db.execute(sql`
        select editorial from edicion where editorial = ${valor} limit 1
      `);
      return filas[0] ? String(filas[0].editorial) : null;
    }
  },
  {
    clave: 'anio',
    get rotulo() { return m.faceta_anio_largo(); },
    get rotuloCorto() { return m.faceta_anio_corto(); },
    get plural() { return m.faceta_anio_plural(); },
    porInicial: false,
    campo: 'anio',
    total: () => unaCifra(sql`select count(distinct anio) as n from edicion where anio is not null`),
    iniciales: SIN_ENTRADAS,
    indice: (o = {}) => aniosPorDecada(o.filtros ?? [], o),
    nombreDe: async (valor) => {
      const anio = Number(valor);
      if (!Number.isInteger(anio)) return null;
      const filas = await db.execute(sql`
        select anio from edicion where anio = ${anio} limit 1
      `);
      return filas[0] ? String(filas[0].anio) : null;
    }
  },
  {
    clave: 'idioma',
    get rotulo() { return m.faceta_idioma_largo(); },
    get rotuloCorto() { return m.faceta_idioma_corto(); },
    get plural() { return m.faceta_idioma_plural(); },
    porInicial: false,
    campo: 'idioma',
    total: () => unaCifra(sql`select count(distinct idioma) as n from edicion`),
    iniciales: SIN_ENTRADAS,
    indice: (o = {}) => idiomasPorFrecuencia(o.filtros ?? [], o),
    nombreDe: async (valor) => {
      const filas = await db.execute(sql`
        select idioma from edicion where idioma = ${valor} limit 1
      `);
      return filas[0] ? String(filas[0].idioma) : null;
    }
  },
  {
    clave: 'localizacion',
    get rotulo() { return m.faceta_localizacion_largo(); },
    get rotuloCorto() { return m.faceta_localizacion_corto(); },
    get plural() { return m.faceta_localizacion_plural(); },
    // Tres casas no necesitan una fila de letras.
    porInicial: false,
    campo: 'localizacion',
    // Casas MÁS estantes, que es lo que se cuenta en el índice. Solo las que
    // tienen algo: una casa sin ejemplares no es una entrada.
    total: () => unaCifra(sql`
      select (
        (select count(distinct l.id) from localizacion l
           join sitio s on s.localizacion_id = l.id
           join ejemplar ej on ej.sitio_id = s.id)
        + (select count(distinct s.id) from sitio s
             join ejemplar ej on ej.sitio_id = s.id)
      ) as n
    `),
    iniciales: SIN_ENTRADAS,
    indice: (o = {}) => localizacionesConSitios(o.filtros ?? [], o),
    nombreDe: async (valor) => {
      const donde = analizarDonde(valor);
      if (donde.sitioId !== undefined) {
        const filas = await db.execute(sql`
          select l.nombre as casa, s.nombre as sitio
          from sitio s join localizacion l on l.id = s.localizacion_id
          where s.id = ${donde.sitioId} limit 1
        `);
        // Con la casa delante, porque «estante 3» solo no dice dónde: es el
        // mismo motivo por el que la ficha lo escribe así.
        return filas[0] ? `${filas[0].casa} · ${filas[0].sitio}` : null;
      }
      if (donde.localizacionId !== undefined) {
        const filas = await db.execute(sql`
          select nombre from localizacion where id = ${donde.localizacionId} limit 1
        `);
        return filas[0] ? String(filas[0].nombre) : null;
      }
      return null;
    }
  },
  {
    clave: 'formato',
    get rotulo() { return m.faceta_formato_largo(); },
    get rotuloCorto() { return m.faceta_formato_corto(); },
    get plural() { return m.faceta_formato_plural(); },
    porInicial: false,
    campo: 'formato',
    total: async () => (await formatos()).length,
    iniciales: SIN_ENTRADAS,
    indice: (o = {}) => formatos(o.filtros),
    nombreDe: async (valor) => nombreDeFormato(valor)
  }
];

/**
 * La faceta de una clave de URL, o null.
 *
 * Es un `find` sobre el array y no un objeto indexado a propósito: con un
 * objeto, `faceta('__proto__')` devolvería el prototipo en vez de null.
 */
export function faceta(clave: string): Faceta | null {
  return FACETAS.find((f) => f.clave === clave) ?? null;
}
