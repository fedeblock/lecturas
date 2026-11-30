import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { FACETAS, faceta, type ClaveFaceta, type Faceta } from './facetas';
import {
  acotar, contarFiltradas, edicionesFiltradas,
  contarEjemplaresFiltrados, ejemplaresFiltrados, type EjemplarFiltrado,
  type OrdenResultados,
  type EntradaIndice, type Filtro
} from './consultas';
import { conPromedio, type Promedio } from '../social/resenas';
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

/**
 * Los filtros puestos, por clave de faceta. Es lo que se serializa a la URL.
 *
 * VARIOS VALORES por faceta: dos autores, tres etiquetas, cuatro años. Dentro de
 * una faceta valen en OR —«de este O de aquel»— y entre facetas en AND. Para año
 * e idioma el AND sería siempre vacío, así que no había alternativa; ver `dondeDe`.
 */
export type Activos = Partial<Record<ClaveFaceta, string[]>>;

/** Los valores de una faceta, siempre como lista. */
const valores = (activos: Activos, clave: ClaveFaceta): string[] => activos[clave] ?? [];

/** La misma lista con `valor` agregado si faltaba, o quitado si estaba. */
function alternar(activos: Activos, clave: ClaveFaceta, valor: string): Activos {
  const ya = valores(activos, clave);
  const resto = ya.filter((v) => v !== valor);
  return { ...activos, [clave]: resto.length === ya.length ? [...ya, valor] : resto };
}

/** Un filtro dibujado como sello que se puede sacar. Uno por VALOR, no por faceta. */
export type FiltroVisible = {
  clave: ClaveFaceta;
  valor: string;
  rotuloCorto: string;
  nombre: string;
  /** La URL sin ESTE valor: tocarlo lo quita y deja los demás. */
  href: string;
};

export type DatosExplorar = {
  clave: ClaveFaceta;
  rotuloCorto: string;
  plural: string;
  porInicial: boolean;
  /** El Segmentado de facetas: a dónde va cada una conservando los filtros. */
  facetas: { clave: ClaveFaceta; rotuloCorto: string; href: string; activa: boolean }[];
  iniciales: (EntradaIndice & { href: string | null })[];
  inicial: string | null;
  entradas: (EntradaIndice & { href: string; activa: boolean })[];
  valor: string | null;
  nombre: string | null;
  filtros: FiltroVisible[];
  /**
   * Ediciones, salvo con un filtro de localización puesto: ahí son COPIAS y un
   * mismo título puede repetirse, una vez por estante. Los tres campos de más
   * solo vienen en ese caso, y son lo que distingue un renglón del de al lado.
   */
  libros: ((ResultadoBusqueda | EjemplarFiltrado) & { resena: Promedio | null })[];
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
  orden: OrdenResultados;
  ordenes: { clave: OrdenResultados; rotulo: string; activo: boolean; href: string }[];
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
  extra: { pagina?: number; inicial?: string; ipagina?: number; orden?: OrdenResultados } = {}
): string {
  // El PRIMER valor de la faceta abierta va en el camino, para que las URLs de
  // siempre —`/explorar/etiqueta/42`— sigan significando lo mismo. Los demás
  // valores de esa misma faceta bajan al query, repetidos: `?etiqueta=7&etiqueta=9`.
  const propios = valores(activos, clave);
  const [primero, ...resto] = propios;
  const camino = primero
    ? `/explorar/${clave}/${encodeURIComponent(primero)}`
    : `/explorar/${clave}`;

  const q = new URLSearchParams();
  for (const v of resto) q.append(clave, v);
  for (const f of FACETAS) {
    if (f.clave === clave) continue;
    for (const v of valores(activos, f.clave)) q.append(f.clave, v);
  }
  if (extra.inicial) q.set('inicial', extra.inicial);
  // La página 1 no se escribe: `/explorar/etiqueta/42` y `…?pagina=1` son la
  // misma pantalla, y dos URLs para una son dos entradas en el historial.
  if (extra.pagina && extra.pagina > 1) q.set('pagina', String(extra.pagina));
  // El índice pagina aparte de los libros: son dos listas de largos muy
  // distintos —casi tantas etiquetas distintas como ediciones— en la misma pantalla, así
  // que una sola `pagina` movería las dos a la vez.
  if (extra.ipagina && extra.ipagina > 1) q.set('ipagina', String(extra.ipagina));
  // `titulo` es el orden por defecto y NO se escribe, por lo mismo que la página 1:
  // dos URLs para la misma pantalla son dos entradas en el historial.
  if (extra.orden === 'recientes') q.set('orden', 'recientes');

  const s = q.toString();
  return s ? `${camino}?${s}` : camino;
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
    // `getAll`, no `get`: una faceta puede traer varios valores repetidos en el
    // query —`?etiqueta=7&etiqueta=9`— y con `get` se leía solo el primero, así
    // que los demás se perdían en silencio.
    //
    // La faceta ABIERTA también se lee acá, y no se saltea: su primer valor viaja
    // en el camino y el resto en el query, así que si se la salteara, el segundo
    // autor de `/explorar/autor/3?autor=8` desaparecería.
    // Repetidos en la URL: se ignoran en vez de duplicar el sello y el OR.
    const valores = [...new Set(url.searchParams.getAll(f.clave).filter(Boolean))];
    if (valores.length === 0) continue;

    // De a UNA CONSULTA POR FACETA cuando la faceta sabe hacerlo, y en paralelo
    // cuando no. Antes era un `await` por valor dentro del bucle: con
    // `?titulo=a&titulo=b&…` eso encadenaba una agregación `GROUP BY` sobre
    // `edicion` entera por cada valor de la URL, en serie, antes de dibujar nada.
    const nombres = f.nombresDe
      ? await f.nombresDe(valores)
      : await Promise.all(valores.map((v) => f.nombreDe(v)));

    valores.forEach((valor, i) => {
      const nombre = nombres[i];
      if (nombre === null || nombre === undefined) {
        error(404, m.explorar_no_encontrado());
      }
      encontrados.push({ f, valor, nombre });
    });
  }
  return encontrados;
}

export async function pantallaExplorar(
  claveFaceta: string,
  valorRuta: string | null,
  url: URL
): Promise<DatosExplorar> {
  const f = faceta(claveFaceta);
  if (!f) error(404, m.explorar_faceta_no_existe());

  // Todos los valores de todas las facetas: los del query más el del camino. El
  // del camino va PRIMERO en su faceta, que es lo que mantiene estable la URL
  // —`urlExplorar` vuelve a poner el primero en el camino.
  const delQuery = await filtrosDeQuery(url, f.clave);

  let nombre: string | null = null;
  let puestos = delQuery;
  if (valorRuta !== null) {
    nombre = await f.nombreDe(valorRuta);
    if (nombre === null) error(404, m.explorar_no_encontrado());
    // Si el mismo valor viene también repetido en el query, no se cuenta dos veces.
    puestos = [
      { f, valor: valorRuta, nombre },
      ...delQuery.filter((o) => !(o.f.clave === f.clave && o.valor === valorRuta))
    ];
  }

  // Ordenados por FACETA, en el mismo orden que el Segmentado de arriba. No por
  // orden de llegada: de la URL no se puede saber cuál se puso primero, así que
  // «orden de llegada» habría sido en realidad «el del camino primero», que es
  // arbitrario y hace que los sellos salten de sitio al cambiar de faceta.
  const ordenDeFacetas = new Map(FACETAS.map((x, i) => [x.clave, i]));
  puestos = [...puestos].sort((a, b) => ordenDeFacetas.get(a.f.clave)! - ordenDeFacetas.get(b.f.clave)!);

  const activos: Activos = {};
  for (const o of puestos) {
    activos[o.f.clave] = [...(activos[o.f.clave] ?? []), o.valor];
  }

  // LA regla que sostiene todo: el índice de una faceta se cuenta contra las
  // OTRAS facetas, nunca contra la propia. Contar la etiqueta sobre un conjunto
  // ya filtrado por esa misma etiqueta dejaría el índice en una sola entrada, y
  // se vería bien hasta que alguien intentara cambiar de etiqueta.
  //
  // Con varios valores por faceta esto importa MÁS, no menos: si el índice de
  // etiquetas se contara contra las etiquetas ya elegidas, agregar la segunda
  // sería imposible — solo aparecerían las que conviven con la primera en el mismo
  // libro, y el OR que se quiere es justamente «esta O aquella».
  const filtrosOtros: Filtro[] = puestos
    .filter((o) => o.f.clave !== f.clave)
    .map((o) => ({ campo: o.f.campo, valor: o.valor }));
  const filtrosTodos: Filtro[] = puestos.map((o) => ({ campo: o.f.campo, valor: o.valor }));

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

  // El índice tiene su propia página. No es un lujo: un catálogo real puede tener miles de
  // etiquetas distintas, y la J sola tiene cientos de autores. Sin paginarlo, nueve de
  // las veintisiete letras quedaban truncadas y 1133 etiquetas eran
  // inalcanzables desde Explorar — justo el activo que el bloque de temas del
  // inicio llama «el más desaprovechado del catálogo».
  const ipagina = Math.max(Number(url.searchParams.get('ipagina') ?? 1) || 1, 1);

  // Cualquier cosa que no sea exactamente `recientes` es el orden alfabético: un
  // `?orden=loquesea` de una URL retocada no tiene que romper la pantalla.
  const ordenLibros: OrdenResultados =
    url.searchParams.get('orden') === 'recientes' ? 'recientes' : 'titulo';

  /*
    Con un filtro de localización puesto, la lista deja de ser de ediciones y
    pasa a ser de COPIAS: dos ejemplares del mismo título en dos estantes son
    dos renglones. Es lo único honesto con el dato — con una lista de ediciones
    la segunda copia no tiene dónde mostrarse—, y es el único caso en que pasa:
    ninguna otra faceta cuelga del ejemplar, así que las otras seis siguen
    devolviendo ediciones y no hay nada polimórfico que sostener.
  */
  const porCopia = valores(activos, 'localizacion').length > 0;

  const [entradasCrudas, libros, total] = await Promise.all([
    f.indice({
      inicial, filtros: filtrosOtros,
      // Una de más: si vuelve, hay página siguiente. Es más barato que un
      // count(distinct) sobre miles de etiquetas en cada carga, que es la razón por
      // la que el Explorar viejo ya lo hacía así.
      limite: ENTRADAS_POR_PAGINA + 1,
      desplazamiento: (ipagina - 1) * ENTRADAS_POR_PAGINA
    }),
    porCopia
      ? ejemplaresFiltrados(filtrosTodos, { limite, desplazamiento }, ordenLibros)
      : edicionesFiltradas(filtrosTodos, { limite, desplazamiento }, ordenLibros),
    porCopia ? contarEjemplaresFiltrados(filtrosTodos) : contarFiltradas(filtrosTodos)
  ]);

  const hayMasEntradas = entradasCrudas.length > ENTRADAS_POR_PAGINA;
  const entradas = entradasCrudas.slice(0, ENTRADAS_POR_PAGINA);

  const totalPaginas = Math.max(Math.ceil(total / POR_PAGINA), 1);

  return {
    clave: f.clave,
    rotuloCorto: f.rotuloCorto,
    plural: f.plural,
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
        // En títulos la letra ES el filtro y va al camino, pero REEMPLAZA en vez
        // de sumarse: la fila A-Z es un índice alfabético, no una lista de valores.
        // «Títulos con C o con R» no es algo que nadie quiera, y además rompería el
        // `aria-current="page"` de la fila, que significa «esta es la actual», una.
        // La selección múltiple es para las facetas con valores de verdad: autor,
        // etiqueta, editorial, año, idioma.
        : f.clave === 'titulo'
          ? urlExplorar(f.clave, { ...activos, [f.clave]: [i.valor] })
          : urlExplorar(f.clave, { ...activos, [f.clave]: [] }, { inicial: i.valor })
    })),
    inicial: inicial ?? null,

    // Nada de lo que se ve en el índice devuelve una lista vacía: las entradas
    // en cero no se emiten (los joins internos de las consultas ya las
    // descartan), y las cifras son las de los filtros ya puestos.
    // Cada entrada ALTERNA: si no está puesta, la agrega; si está, la saca. Así el
    // índice sirve para sumar la segunda etiqueta y también para quitarla desde el
    // mismo sitio donde se eligió, sin ir a buscar su sello.
    entradas: entradas.map((e) => ({
      ...e,
      href: f.clave === 'titulo'
        ? urlExplorar(f.clave, { ...activos, [f.clave]: [e.valor] })
        : urlExplorar(f.clave, alternar(activos, f.clave, e.valor)),
      activa: valores(activos, f.clave).includes(e.valor)
    })),

    valor: valorRuta,
    nombre,

    // Un sello por VALOR, no por faceta: con tres etiquetas puestas hay tres
    // sellos, y cada uno se saca solo dejando los otros dos. Van en el orden en
    // que se pusieron.
    filtros: puestos.map((o) => ({
      clave: o.f.clave,
      valor: o.valor,
      rotuloCorto: o.f.rotuloCorto,
      nombre: o.nombre,
      href: urlExplorar(f.clave, alternar(activos, o.f.clave, o.valor))
    })),

    // El promedio de reseñas de cada obra, en una consulta para la página
    // entera. Va acá y no dentro de `edicionesFiltradas` porque esa consulta la
    // comparten el índice y los contadores, y ninguno de los dos lo necesita.
    libros: await conPromedio(libros),
    total,
    pagina,
    totalPaginas,
    // La paginación conserva la inicial abierta: cambiar de página y perder la
    // letra dejaría la lista en otro sitio del que se estaba mirando.
    hrefAnterior: pagina > 1
      ? urlExplorar(f.clave, activos, { inicial, ipagina, orden: ordenLibros, pagina: pagina - 1 })
      : null,
    hrefSiguiente: pagina < totalPaginas
      ? urlExplorar(f.clave, activos, { inicial, ipagina, orden: ordenLibros, pagina: pagina + 1 })
      : null,

    // Paginar el índice no mueve los libros: los filtros no cambiaron, así que
    // la página de libros viaja igual.
    ipagina,
    hrefEntradasAnterior: ipagina > 1
      ? urlExplorar(f.clave, activos, { inicial, pagina, orden: ordenLibros, ipagina: ipagina - 1 })
      : null,
    hrefEntradasSiguiente: hayMasEntradas
      ? urlExplorar(f.clave, activos, { inicial, pagina, orden: ordenLibros, ipagina: ipagina + 1 })
      : null,
    hrefAzar: urlAzar(activos),

    /**
     * Los dos órdenes, cada uno con su enlace. No es un `<select>` con JavaScript:
     * son dos enlaces que conservan todo lo demás —faceta, valores, letra, página del
     * índice— y vuelven a la página 1 de libros, que es lo correcto: la página 7 de un
     * orden no tiene nada que ver con la 7 del otro.
     */
    orden: ordenLibros,
    ordenes: [
      { clave: 'titulo' as const, rotulo: 'A-Z', activo: ordenLibros === 'titulo' },
      { clave: 'recientes' as const, rotulo: m.explorar_orden_recientes(), activo: ordenLibros === 'recientes' }
    ].map((o) => ({
      ...o,
      href: urlExplorar(f.clave, activos, { inicial, ipagina, orden: o.clave })
    }))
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
    for (const v of valores(activos, f.clave)) q.append(f.clave, v);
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
    for (const valor of url.searchParams.getAll(f.clave)) {
      if (valor) filtros.push({ campo: f.campo, valor });
    }
  }
  return filtros;
}

export { POR_PAGINA };
