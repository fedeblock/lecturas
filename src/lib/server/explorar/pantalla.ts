import { error } from '@sveltejs/kit';
import { FACETAS, faceta, type ClaveFaceta, type Faceta } from './facetas';
import {
  acotar, contarFiltradas, edicionesFiltradas,
  type EntradaIndice, type Filtro
} from './consultas';
import type { ResultadoBusqueda } from '../busqueda/texto';

/**
 * Explorar es UNA pantalla, no tres.
 *
 * Antes el recorrido era: menú de seis facetas → índice de la elegida → libros.
 * Tres cargas de página para ver un libro, y el primer nivel era un menú de
 * menús que no mostraba ni un título. Peor: el índice y los resultados vivían
 * en pantallas distintas, así que pasar de «Filosofía» a «Psicoanálisis»
 * costaba dos veces atrás.
 *
 * Acá el índice y los libros se dibujan juntos, y los valores se SUMAN: etiqueta
 * más año más idioma, cada uno un filtro que se toca y se quita. Explorar es
 * angostar, no empezar de nuevo.
 *
 * Las URLs son las de antes —`/explorar/[faceta]`, `/explorar/[faceta]/[valor]`—
 * y los filtros extra viajan como query (`?anio=1975&idioma=spa`). Lo que
 * cambia es que cada una dibuja el índice y los libros a la vez.
 */

const POR_PAGINA = 50;
const ENTRADAS_POR_PAGINA = 100;

/** Los filtros puestos, por clave de faceta. Es lo que se serializa a la URL. */
export type Activos = Partial<Record<ClaveFaceta, string>>;

/** Un filtro dibujado como sello que se puede sacar. */
export type FiltroVisible = {
  clave: ClaveFaceta;
  rotuloCorto: string;
  nombre: string;
  /** La URL SIN este filtro: tocarlo lo quita. */
  href: string;
};

export type DatosExplorar = {
  clave: ClaveFaceta;
  rotuloCorto: string;
  porInicial: boolean;
  /** El Segmentado de facetas: a dónde va cada una conservando los filtros. */
  facetas: { clave: ClaveFaceta; rotuloCorto: string; href: string; activa: boolean }[];
  iniciales: (EntradaIndice & { href: string | null })[];
  inicial: string | null;
  entradas: (EntradaIndice & { href: string; activa: boolean })[];
  valor: string | null;
  nombre: string | null;
  filtros: FiltroVisible[];
  libros: ResultadoBusqueda[];
  total: number;
  pagina: number;
  totalPaginas: number;
  /** null en los extremos: la plantilla dibuja un hueco, no un enlace muerto. */
  hrefAnterior: string | null;
  hrefSiguiente: string | null;
  /** El índice pagina aparte de los libros. */
  ipagina: number;
  hrefEntradasAnterior: string | null;
  hrefEntradasSiguiente: string | null;
  /** «Al azar», conservando los filtros puestos. */
  hrefAzar: string;
};

/**
 * La URL de Explorar para una faceta abierta y un conjunto de filtros.
 *
 * El valor de la faceta ABIERTA va en el camino; los de las otras, en el query.
 * Por eso cambiar de faceta conserva todo: al pasar de `etiqueta/42` a `anio`,
 * la etiqueta baja al query (`/explorar/anio?etiqueta=42`) en vez de perderse.
 */
export function urlExplorar(
  clave: ClaveFaceta,
  activos: Activos,
  extra: { pagina?: number; inicial?: string; ipagina?: number } = {}
): string {
  const valor = activos[clave];
  const camino = valor ? `/explorar/${clave}/${encodeURIComponent(valor)}` : `/explorar/${clave}`;

  const q = new URLSearchParams();
  for (const f of FACETAS) {
    if (f.clave === clave) continue;
    const v = activos[f.clave];
    if (v) q.set(f.clave, v);
  }
  if (extra.inicial) q.set('inicial', extra.inicial);
  // La página 1 no se escribe: `/explorar/etiqueta/42` y `…?pagina=1` son la
  // misma pantalla, y dos URLs para una son dos entradas en el historial.
  if (extra.pagina && extra.pagina > 1) q.set('pagina', String(extra.pagina));
  // El índice pagina aparte de los libros: son dos listas de largos muy
  // distintos —1233 etiquetas contra 1827 ediciones— en la misma pantalla, así
  // que una sola `pagina` movería las dos a la vez.
  if (extra.ipagina && extra.ipagina > 1) q.set('ipagina', String(extra.ipagina));

  const s = q.toString();
  return s ? `${camino}?${s}` : camino;
}

function sinFiltro(activos: Activos, clave: ClaveFaceta, abierta: ClaveFaceta): string {
  const resto: Activos = { ...activos };
  delete resto[clave];
  // Si lo que se quita es el valor de la faceta abierta, la pantalla sigue
  // siendo la de esa faceta: se vuelve a su índice completo, no a otra.
  return urlExplorar(abierta, resto);
}

/**
 * La fila A-Z entera, con el cajón '#' al final, y las cifras que haya.
 *
 * El SQL agrupa, así que solo devuelve las letras QUE TIENEN algo. Si la fila se
 * dibujara con eso, cambiaría de largo con cada filtro y la Q se correría de
 * sitio bajo el pulgar entre una pantalla y la siguiente. Peor: no se sabría si
 * la W falta porque no hay autores con W o porque el filtro los sacó.
 *
 * Así que la fila es fija —a-z más '#'— y las letras sin entradas van en cero,
 * que es lo que la plantilla dibuja en tenue. El hueco es información.
 *
 * El alfabeto es a-z y nada más porque `titulo_norm` y `nombre_norm` vienen sin
 * acentos: «Ñ» se pliega a la N y «Últimos» a la U. Todo lo que no sea una letra
 * —cifras, comillas, paréntesis— cae en '#', igual que en el SQL.
 */
const ALFABETO = [...'abcdefghijklmnopqrstuvwxyz', '#'];

function filaDeLetras(conDatos: EntradaIndice[]): EntradaIndice[] {
  const porValor = new Map(conDatos.map((e) => [e.valor, e]));
  return ALFABETO.map((letra) => porValor.get(letra) ?? {
    valor: letra, etiqueta: letra.toUpperCase(), conteo: 0
  });
}

/** La inicial de un nombre ya normalizado, con la misma regla que el SQL. */
function inicialDe(texto: string): string {
  const c = texto.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0);
  return c >= 'a' && c <= 'z' ? c : '#';
}

/**
 * Los filtros de las OTRAS facetas, leídos del query string, con su nombre
 * legible. Un valor que no existe es un 404 y no una lista vacía, igual que en
 * el camino: `?etiqueta=99999` tiene que decir que no lo encontramos, no
 * mostrar la pantalla entera sin un solo libro y sin explicar por qué.
 */
async function filtrosDeQuery(url: URL, abierta: ClaveFaceta) {
  const encontrados: { f: Faceta; valor: string; nombre: string }[] = [];
  for (const f of FACETAS) {
    if (f.clave === abierta) continue;
    const valor = url.searchParams.get(f.clave);
    if (!valor) continue;
    const nombre = await f.nombreDe(valor);
    if (nombre === null) error(404, 'No encontramos eso en el catálogo.');
    encontrados.push({ f, valor, nombre });
  }
  return encontrados;
}

export async function pantallaExplorar(
  claveFaceta: string,
  valorRuta: string | null,
  url: URL
): Promise<DatosExplorar> {
  const f = faceta(claveFaceta);
  if (!f) error(404, 'No existe esa forma de explorar.');

  const otros = await filtrosDeQuery(url, f.clave);

  const activos: Activos = {};
  for (const o of otros) activos[o.f.clave] = o.valor;

  let nombre: string | null = null;
  if (valorRuta !== null) {
    nombre = await f.nombreDe(valorRuta);
    if (nombre === null) error(404, 'No encontramos eso en el catálogo.');
    activos[f.clave] = valorRuta;
  }

  // LA regla que sostiene todo: el índice de una faceta se cuenta contra las
  // OTRAS facetas, nunca contra la propia. Contar la etiqueta sobre un conjunto
  // ya filtrado por esa misma etiqueta dejaría el índice en una sola entrada, y
  // se vería bien hasta que alguien intentara cambiar de etiqueta.
  const filtrosOtros: Filtro[] = otros.map((o) => ({ campo: o.f.campo, valor: o.valor }));
  const filtrosTodos: Filtro[] = valorRuta === null
    ? filtrosOtros
    : [...filtrosOtros, { campo: f.campo, valor: valorRuta }];

  // La inicial abierta: la pedida, o la del valor elegido —si alguien llega a
  // un autor por un enlace de la ficha, el índice abre en SU letra y no en la
  // A—, o la primera que tenga contenido. Sin ese último respaldo,
  // /explorar/autor abriría con la fila de letras y nada debajo.
  const iniciales = f.porInicial ? filaDeLetras(await f.iniciales(filtrosOtros)) : [];
  let inicial: string | undefined;
  if (f.porInicial) {
    // La letra abierta tiene que TENER entradas: una letra vacía abriría un
    // índice en blanco, que se lee como una pantalla rota.
    const conEntradas = iniciales.filter((i) => i.conteo > 0);
    const pedida = url.searchParams.get('inicial');
    const delValor = f.clave === 'titulo'
      ? (valorRuta ?? undefined)
      : nombre !== null ? inicialDe(nombre) : undefined;
    inicial = conEntradas.find((i) => i.valor === pedida)?.valor
      ?? conEntradas.find((i) => i.valor === delValor)?.valor
      ?? conEntradas[0]?.valor;
  }

  const pagina = Math.max(Number(url.searchParams.get('pagina') ?? 1) || 1, 1);
  const { limite, desplazamiento } = acotar({
    limite: POR_PAGINA, desplazamiento: (pagina - 1) * POR_PAGINA
  });

  // El índice tiene su propia página. No es un lujo: el catálogo real tiene 1233
  // etiquetas distintas, y la J sola tiene 251 autores. Sin paginarlo, nueve de
  // las veintisiete letras quedaban truncadas y 1133 etiquetas eran
  // inalcanzables desde Explorar — justo el activo que el bloque de temas del
  // inicio llama «el más desaprovechado del catálogo».
  const ipagina = Math.max(Number(url.searchParams.get('ipagina') ?? 1) || 1, 1);

  const [entradasCrudas, libros, total] = await Promise.all([
    f.indice({
      inicial, filtros: filtrosOtros,
      // Una de más: si vuelve, hay página siguiente. Es más barato que un
      // count(distinct) sobre 1233 etiquetas en cada carga, que es la razón por
      // la que el Explorar viejo ya lo hacía así.
      limite: ENTRADAS_POR_PAGINA + 1,
      desplazamiento: (ipagina - 1) * ENTRADAS_POR_PAGINA
    }),
    edicionesFiltradas(filtrosTodos, { limite, desplazamiento }),
    contarFiltradas(filtrosTodos)
  ]);

  const hayMasEntradas = entradasCrudas.length > ENTRADAS_POR_PAGINA;
  const entradas = entradasCrudas.slice(0, ENTRADAS_POR_PAGINA);

  const totalPaginas = Math.max(Math.ceil(total / POR_PAGINA), 1);

  return {
    clave: f.clave,
    rotuloCorto: f.rotuloCorto,
    porInicial: f.porInicial,

    facetas: FACETAS.map((otra) => ({
      clave: otra.clave,
      rotuloCorto: otra.rotuloCorto,
      href: urlExplorar(otra.clave, activos),
      activa: otra.clave === f.clave
    })),

    // Las letras sin entradas NO se esconden: el hueco es información, y además
    // la fila no cambia de largo al filtrar, así que la Q no se corre de sitio
    // bajo el pulgar cuando se agrega un idioma. Se emiten con href null y la
    // plantilla las dibuja como <span> en tenue.
    iniciales: iniciales.map((i) => ({
      ...i,
      href: i.conteo === 0
        ? null
        // En títulos la letra ES el filtro: va al camino. En autor y editorial
        // las letras indexan AUTORES, no libros, así que la letra es la
        // subnavegación del índice y el autor elegido se suelta al cambiarla.
        : f.clave === 'titulo'
          ? urlExplorar(f.clave, { ...activos, [f.clave]: i.valor })
          : urlExplorar(f.clave, { ...activos, [f.clave]: undefined }, { inicial: i.valor })
    })),
    inicial: inicial ?? null,

    // Nada de lo que se ve en el índice devuelve una lista vacía: las entradas
    // en cero no se emiten (los joins internos de las consultas ya las
    // descartan), y las cifras son las de los filtros ya puestos.
    entradas: entradas.map((e) => ({
      ...e,
      href: urlExplorar(f.clave, { ...activos, [f.clave]: e.valor }),
      activa: e.valor === valorRuta
    })),

    valor: valorRuta,
    nombre,

    filtros: [
      ...otros.map((o) => ({
        clave: o.f.clave,
        rotuloCorto: o.f.rotuloCorto,
        nombre: o.nombre,
        href: sinFiltro(activos, o.f.clave, f.clave)
      })),
      ...(valorRuta !== null && nombre !== null
        ? [{
            clave: f.clave,
            rotuloCorto: f.rotuloCorto,
            nombre,
            href: sinFiltro(activos, f.clave, f.clave)
          }]
        : [])
    ],

    libros,
    total,
    pagina,
    totalPaginas,
    // La paginación conserva la inicial abierta: cambiar de página y perder la
    // letra dejaría la lista en otro sitio del que se estaba mirando.
    hrefAnterior: pagina > 1
      ? urlExplorar(f.clave, activos, { inicial, ipagina, pagina: pagina - 1 })
      : null,
    hrefSiguiente: pagina < totalPaginas
      ? urlExplorar(f.clave, activos, { inicial, ipagina, pagina: pagina + 1 })
      : null,

    // Paginar el índice no mueve los libros: los filtros no cambiaron, así que
    // la página de libros viaja igual.
    ipagina,
    hrefEntradasAnterior: ipagina > 1
      ? urlExplorar(f.clave, activos, { inicial, pagina, ipagina: ipagina - 1 })
      : null,
    hrefEntradasSiguiente: hayMasEntradas
      ? urlExplorar(f.clave, activos, { inicial, pagina, ipagina: ipagina + 1 })
      : null,
    hrefAzar: urlAzar(activos)
  };
}

/**
 * «Al azar» recibe TODOS los filtros por query —incluido el de la faceta
 * abierta, que acá ya no tiene un camino donde vivir— y devuelve un libro de
 * los que quedaron.
 */
export function urlAzar(activos: Activos): string {
  const q = new URLSearchParams();
  for (const f of FACETAS) {
    const v = activos[f.clave];
    if (v) q.set(f.clave, v);
  }
  const s = q.toString();
  return s ? `/explorar/azar?${s}` : '/explorar/azar';
}

/**
 * Los filtros de una URL de «Al azar». Un valor ilegible no se descarta —eso
 * ampliaría el resultado— sino que se pasa tal cual: `dondeDe` lo convierte en
 * una condición imposible y no sale ningún libro, que es lo correcto.
 */
export function filtrosDeAzar(url: URL): Filtro[] {
  const filtros: Filtro[] = [];
  for (const f of FACETAS) {
    const valor = url.searchParams.get(f.clave);
    if (valor) filtros.push({ campo: f.campo, valor });
  }
  return filtros;
}

export { POR_PAGINA };
