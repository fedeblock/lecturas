import { sql, type SQL } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { analizarDonde } from '$lib/localizaciones';
import type { ResultadoBusqueda } from '../busqueda/texto';

/**
 * Una entrada de un índice: el valor que va en la URL, cómo se lee, y cuántos
 * libros hay.
 *
 * `grupo` es el encabezado bajo el que cae, para las facetas que agrupan sus
 * entradas: «Años 1970» en la de año, el nombre de la casa en la de
 * localización. Va el texto ENTERO y no el dato crudo —era `decada`, y la
 * plantilla le pegaba «Años » delante— porque el encabezado de la segunda no se
 * lee igual que el de la primera, y esa frase es del que sabe qué está
 * agrupando y no del que lo dibuja.
 */
export type EntradaIndice = {
  valor: string;
  etiqueta: string;
  conteo: number;
  grupo?: string;
};

export type Pagina = { limite?: number; desplazamiento?: number };

export type CampoFiltro =
  | 'inicialTitulo' | 'autor' | 'etiqueta' | 'editorial' | 'anio' | 'idioma' | 'localizacion' | 'formato';

/** Un filtro puesto: qué campo y con qué valor. */
export type Filtro = { campo: CampoFiltro; valor: string };

/**
 * Acota límite y desplazamiento. Los dos suelen llegar de un query string, así
 * que un negativo o un no-finito se corrigen en vez de convertirse en un
 * LIMIT/OFFSET inválido que Postgres rechazaría con un 500. Es la misma
 * política que `buscarTexto`.
 */
export function acotar(p: Pagina = {}): { limite: number; desplazamiento: number } {
  const limite = Number.isFinite(p.limite)
    ? Math.min(Math.max(Math.trunc(p.limite as number), 1), 200)
    : 100;
  const desplazamiento = Number.isFinite(p.desplazamiento)
    ? Math.max(Math.trunc(p.desplazamiento as number), 0)
    : 0;
  return { limite, desplazamiento };
}

/**
 * La inicial de una cadena ya normalizada, para agrupar.
 *
 * `titulo_norm` y `nombre_norm` vienen en minúsculas y SIN acentos —«Últimos
 * testigos» se guarda como `ultimos testigos`—, así que la Ú cae en la U y no
 * en un cajón propio. Todo lo que no sea una letra a-z (cifras, comillas,
 * paréntesis) va al cajón '#': son 14 ediciones del catálogo real.
 */
const INICIAL = (columna: SQL) => sql`
  case when left(${columna}, 1) between 'a' and 'z' then left(${columna}, 1) else '#' end
`;

/**
 * El orden de la fila de letras: A-Z y el cajón '#' al final.
 *
 * Sin esto, `order by 1` pone '#' primero —vale menos que 'a' en ASCII— y el
 * índice de autores abría en un cajón con un solo nombre japonés en vez de en
 * la A. Es además la convención de cualquier índice de biblioteca.
 *
 * Repite la expresión en vez de citar el alias `valor`: Postgres admite un
 * alias de salida en ORDER BY solo como referencia suelta, nunca dentro de una
 * expresión. El `1` final sí es la posición de la columna, que es legal.
 */
const ORDEN_INICIAL = (columna: SQL) =>
  sql`case when ${INICIAL(columna)} = '#' then 1 else 0 end, 1`;

export async function inicialesDeTitulo(filtros: Filtro[] = []): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select ${INICIAL(sql`e.titulo_norm`)} as valor, count(*) as conteo
    from edicion e
    where ${dondeDe(filtros)}
    group by 1 order by ${ORDEN_INICIAL(sql`e.titulo_norm`)}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor).toUpperCase(), conteo: Number(f.conteo)
  }));
}

export async function inicialesDeAutor(filtros: Filtro[] = []): Promise<EntradaIndice[]> {
  // El join con `edicion` no está por gusto: sin él la cifra de cada letra
  // cuenta autores del catálogo entero y no los que quedan con los filtros
  // puestos, así que la B diría 47 y al abrirla habría tres.
  const filas = await db.execute(sql`
    select ${INICIAL(sql`a.nombre_norm`)} as valor, count(distinct a.id) as conteo
    from autor a
    join obra_autor oa on oa.autor_id = a.id
    join edicion e on e.obra_id = oa.obra_id
    where ${dondeDe(filtros)}
    group by 1 order by ${ORDEN_INICIAL(sql`a.nombre_norm`)}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor).toUpperCase(), conteo: Number(f.conteo)
  }));
}

export async function inicialesDeEditorial(filtros: Filtro[] = []): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select ${INICIAL(sql`lower(unaccent(e.editorial))`)} as valor,
           count(distinct e.editorial) as conteo
    from edicion e
    where e.editorial is not null and e.editorial <> ''
      and ${dondeDe(filtros)}
    group by 1 order by ${ORDEN_INICIAL(sql`lower(unaccent(e.editorial))`)}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor).toUpperCase(), conteo: Number(f.conteo)
  }));
}

export async function autoresPorInicial(
  inicial: string, filtros: Filtro[] = [], p: Pagina = {}
): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  // El join interno ya descarta a los autores que quedan en cero: nada de lo
  // que se ve en el índice devuelve una lista vacía.
  const filas = await db.execute(sql`
    select a.id as valor, a.nombre as etiqueta, count(distinct e.id) as conteo
    from autor a
    join obra_autor oa on oa.autor_id = a.id
    join edicion e on e.obra_id = oa.obra_id
    where ${INICIAL(sql`a.nombre_norm`)} = ${inicial}
      and ${dondeDe(filtros)}
    group by a.id, a.nombre
    order by a.nombre_norm asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.etiqueta), conteo: Number(f.conteo)
  }));
}

export async function editorialesPorInicial(
  inicial: string, filtros: Filtro[] = [], p: Pagina = {}
): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select e.editorial as valor, e.editorial as etiqueta, count(*) as conteo
    from edicion e
    where e.editorial is not null and e.editorial <> ''
      and ${INICIAL(sql`lower(unaccent(e.editorial))`)} = ${inicial}
      and ${dondeDe(filtros)}
    group by e.editorial
    order by lower(unaccent(e.editorial)) asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.etiqueta), conteo: Number(f.conteo)
  }));
}

/**
 * Las etiquetas van por cantidad y no alfabéticamente: con 1233 etiquetas sin
 * curar, lo útil es ver primero la que tiene 348 libros, no la que tiene uno.
 */
export async function etiquetasPorFrecuencia(
  filtros: Filtro[] = [], p: Pagina = {}
): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select t.id as valor, t.nombre as etiqueta, count(*) as conteo
    from tag t
    join edicion_tag et on et.tag_id = t.id
    join edicion e on e.id = et.edicion_id
    where ${dondeDe(filtros)}
    group by t.id, t.nombre
    order by count(*) desc, t.nombre asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.etiqueta), conteo: Number(f.conteo)
  }));
}

/**
 * Un año por entrada, con la década a la que pertenece.
 *
 * La década NO es el valor: `/explorar/anio/1967` filtra por año exacto, así
 * que la década es solo el encabezado con el que la plantilla agrupa la lista.
 * Devolverla calculada acá evita repetir el cálculo en el template.
 *
 * Las ediciones sin año simplemente no aparecen: son un dato que falta, no una
 * década más.
 */
export async function aniosPorDecada(
  filtros: Filtro[] = [], p: Pagina = {}
): Promise<EntradaIndice[]> {
  // El LIMIT/OFFSET no es una optimización: sin él esta consulta devolvía SIEMPRE
  // los 118 años del catálogo, `pantallaExplorar` recortaba a 100 y los 18 más
  // viejos —todo lo anterior a ~1927— no tenían enlace en ninguna parte. Y como el
  // recorte se hacía después, `hayMasEntradas` quedaba en true para siempre: el
  // «Más →» se dibujaba, se podía apretar, y devolvía los mismos 100 años. Es el
  // mismo defecto que dejó inalcanzables 1133 etiquetas, una faceta más allá.
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select e.anio as anio, (e.anio / 10) * 10 as decada, count(*) as conteo
    from edicion e
    where e.anio is not null
      and ${dondeDe(filtros)}
    group by 1, 2
    order by 1 desc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.anio),
    etiqueta: String(f.anio),
    grupo: `Años ${f.decada}`,
    conteo: Number(f.conteo)
  }));
}

/**
 * Dónde está lo que hay en papel: cada casa y, debajo, sus estantes.
 *
 * El único índice de DOS niveles. La casa entera y cada uno de sus sitios son
 * entradas hermanas de la misma lista —la casa primero, rotulada «Toda la
 * casa»— y el nombre de la casa va en `grupo`, que es lo que dibuja el
 * encabezado. Así cada nivel tiene su escape: se puede pedir la casa entera sin
 * elegir estante.
 *
 * Cuenta EDICIONES y no ejemplares, igual que las otras seis: dos copias del
 * mismo libro en el mismo estante son un libro ahí. El conteo de la casa no es
 * la suma de sus estantes por lo mismo — la misma edición en dos estantes suma
 * uno en cada uno y uno en la casa.
 *
 * Un sitio sin ejemplares no aparece, como en todas las facetas: el índice se
 * arma con lo que hay y no con el catálogo de valores posibles. Un ejemplar sin
 * sitio tampoco cae en ninguna casa, ni siquiera en la de su dueño.
 */
export async function localizacionesConSitios(
  filtros: Filtro[] = [], p: Pagina = {}
): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    with por_sitio as (
      select s.id as sitio_id, s.nombre as sitio, s.orden as orden,
             l.id as casa_id, l.nombre as casa,
             count(distinct e.id) as conteo
      from sitio s
      join localizacion l on l.id = s.localizacion_id
      join ejemplar ej on ej.sitio_id = s.id
      join edicion e on e.id = ej.edicion_id
      where ${dondeDe(filtros)}
      group by 1, 2, 3, 4, 5
    ),
    por_casa as (
      select l.id as casa_id, l.nombre as casa, count(distinct e.id) as conteo
      from localizacion l
      join sitio s on s.localizacion_id = l.id
      join ejemplar ej on ej.sitio_id = s.id
      join edicion e on e.id = ej.edicion_id
      where ${dondeDe(filtros)}
      group by 1, 2
    )
    select casa_id, casa, conteo, null::int as orden, true as es_casa,
           null::int as sitio_id, null::text as sitio
      from por_casa
    union all
    select casa_id, casa, conteo, orden, false as es_casa, sitio_id, sitio
      from por_sitio
    order by casa asc, es_casa desc, orden asc, sitio asc
    limit ${limite} offset ${desplazamiento}
  `);

  return filas.map((f) => ({
    valor: f.es_casa ? `casa:${f.casa_id}` : `sitio:${f.sitio_id}`,
    etiqueta: f.es_casa ? m.explorar_toda_la_casa() : String(f.sitio),
    grupo: String(f.casa),
    conteo: Number(f.conteo)
  }));
}

/** Los dos valores de la faceta de formato, en el orden en que se ofrecen. */
const FORMATOS_DE_COPIA = ['fisico', 'digital'] as const;
type FormatoDeCopia = (typeof FORMATOS_DE_COPIA)[number];

const esFormato = (valor: string): valor is FormatoDeCopia =>
  (FORMATOS_DE_COPIA as readonly string[]).includes(valor);

/** Cómo se lee un formato, o null si no es ninguno de los dos. */
export function nombreDeFormato(valor: string): string | null {
  if (!esFormato(valor)) return null;
  return valor === 'fisico' ? m.buscar_formato_fisico() : m.buscar_formato_digital();
}

/**
 * Cuántos LIBROS hay en papel y cuántos en ebook. El que está en los dos cuenta
 * en cada uno, así que las cifras no suman el total del catálogo.
 */
export async function formatos(filtros: Filtro[] = []): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select ej.tipo as valor, count(distinct e.id) as conteo
    from edicion e
    join ejemplar ej on ej.edicion_id = e.id and ej.retirado_en is null
    where ${dondeDe(filtros)}
    group by 1
  `);
  return FORMATOS_DE_COPIA.flatMap((valor) => {
    const fila = filas.find((f) => f.valor === valor);
    return fila
      ? [{ valor, etiqueta: nombreDeFormato(valor)!, conteo: Number(fila.conteo) }]
      : [];
  });
}

export async function idiomasPorFrecuencia(
  filtros: Filtro[] = [], p: Pagina = {}
): Promise<EntradaIndice[]> {
  // Paginada por el mismo motivo que los años, aunque hoy no se note: esta base
  // tiene 7 idiomas y no llega al recorte de 100. Un catálogo con más los perdería
  // en silencio igual, y dejar dos firmas distintas invita a que la próxima faceta
  // copie la equivocada.
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select e.idioma as valor, count(*) as conteo
    from edicion e
    where ${dondeDe(filtros)}
    group by 1 order by count(*) desc, 1 asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor), conteo: Number(f.conteo)
  }));
}

/**
 * La condición WHERE de cada faceta.
 *
 * El valor SIEMPRE entra como parámetro (`${valor}`), nunca interpolado: llega
 * de la URL. Para año se convierte a número primero, porque comparar un
 * integer contra texto arbitrario aborta la consulta con un error de Postgres
 * en vez de devolver cero filas — y un año ilegible en la URL tiene que dar
 * una lista vacía, no un 500.
 */
function condicion(campo: CampoFiltro, valor: string): SQL | null {
  switch (campo) {
    case 'inicialTitulo':
      return sql`${INICIAL(sql`e.titulo_norm`)} = ${valor}`;
    case 'autor': {
      const id = Number(valor);
      if (!Number.isInteger(id) || id <= 0) return null;
      return sql`exists (select 1 from obra_autor oa2 where oa2.obra_id = e.obra_id and oa2.autor_id = ${id})`;
    }
    case 'etiqueta': {
      const id = Number(valor);
      if (!Number.isInteger(id) || id <= 0) return null;
      return sql`exists (select 1 from edicion_tag et2 where et2.edicion_id = e.id and et2.tag_id = ${id})`;
    }
    case 'editorial':
      return sql`e.editorial = ${valor}`;
    case 'anio': {
      const anio = Number(valor);
      if (!Number.isInteger(anio)) return null;
      return sql`e.anio = ${anio}`;
    }
    case 'idioma':
      return sql`e.idioma = ${valor}`;
    case 'formato': {
      // El formato es de las COPIAS, tengan sitio o no: es justo lo que «dónde
      // está» no puede contestar. Una dada de baja ya no está en la casa.
      if (!esFormato(valor)) return null;
      return sql`exists (
        select 1 from ejemplar ejf
        where ejf.edicion_id = e.id and ejf.tipo = ${valor} and ejf.retirado_en is null
      )`;
    }
    case 'localizacion': {
      // El valor lleva prefijo —`casa:3` o `sitio:12`— porque la casa entera y
      // cada uno de sus estantes son entradas hermanas del mismo índice, y el
      // 3 de `localizacion` no es el 3 de `sitio`. Es la misma codificación que
      // usa el selector de buscar.
      //
      // Un ejemplar retirado no aparece y no hace falta pedirlo:
      // `ejemplar_retirado_ck` lo obliga a soltar el sitio. Un digital tampoco:
      // `ejemplar_digital_ck` le prohíbe tenerlo.
      const donde = analizarDonde(valor);
      if (donde.sitioId !== undefined) {
        return sql`exists (
          select 1 from ejemplar ej2
          where ej2.edicion_id = e.id and ej2.sitio_id = ${donde.sitioId}
        )`;
      }
      if (donde.localizacionId !== undefined) {
        return sql`exists (
          select 1 from ejemplar ej2 join sitio s2 on s2.id = ej2.sitio_id
          where ej2.edicion_id = e.id and s2.localizacion_id = ${donde.localizacionId}
        )`;
      }
      return null;
    }
  }
}

/**
 * La condición de VARIOS filtros a la vez, unidos por AND. Es lo que hace que
 * Explorar sea angostar y no empezar de nuevo: etiqueta más año más idioma.
 *
 * Todas las condiciones hablan de `e`, así que sirve en cualquier consulta que
 * tenga `edicion e` en su FROM — el índice de cada faceta y la lista de libros
 * usan la misma.
 *
 * Un valor ilegible —una etiqueta que no es un número, un año que no es un
 * año— devuelve `false` y no se descarta: descartarlo AMPLIARÍA el resultado, y
 * una URL retocada a mano terminaría mostrando más libros que la buena. Con
 * `false` la lista queda vacía, que es lo que corresponde a un filtro que no se
 * puede cumplir.
 */
function dondeDe(filtros: Filtro[]): SQL {
  if (filtros.length === 0) return sql`true`;

  // OR DENTRO DE UNA FACETA, AND ENTRE FACETAS. Dos autores es «de este O de
  // aquel»; autor más idioma es «de este Y en francés».
  //
  // Que sea OR dentro no es una preferencia: para año e idioma el AND sería
  // SIEMPRE vacío —una edición tiene un año y un idioma, no dos— así que
  // «1975 y 1980» no podría devolver nada nunca. Y para etiquetas, con las 1233
  // sin curar que trae Calibre, exigir todas juntas devolvería cero casi siempre.
  //
  // (Si algún día hace falta el AND de etiquetas —«filosofía Y francés» dentro de
  // la misma faceta— es otra cosa y necesita su propio control en la interfaz: no
  // se puede deducir de la URL cuál de los dos quiso quien la escribió.)
  const porCampo = new Map<CampoFiltro, (SQL | null)[]>();
  for (const f of filtros) {
    const ya = porCampo.get(f.campo) ?? [];
    ya.push(condicion(f.campo, f.valor));
    porCampo.set(f.campo, ya);
  }

  const grupos: SQL[] = [];
  for (const condiciones of porCampo.values()) {
    // Un valor ilegible dentro de un OR no puede descartarse sin más: descartarlo
    // AMPLIARÍA el grupo. Se convierte en `false`, que dentro de un OR es neutro
    // y deja que los demás valores del mismo campo sigan valiendo — que es lo que
    // corresponde cuando alguien retoca una URL con tres etiquetas y una está mal.
    const partes = condiciones.map((c) => c ?? sql`false`);
    grupos.push(sql`(${sql.join(partes, sql` or `)})`);
  }

  return sql.join(grupos, sql` and `);
}

/** Cómo se ordenan los libros de una faceta. */
export type OrdenResultados = 'titulo' | 'recientes';

/**
 * `coalesce(max(ej.creado), e.creado)`: cuándo entró esto en la biblioteca.
 *
 * La fecha del EJEMPLAR y no la de la edición, porque lo que llega es una copia:
 * escanear el segundo tomo de algo que ya estaba lo sube, y así tiene que ser — lo
 * que se acaba de agregar es esa copia. `max` porque una edición puede tener varias.
 *
 * El `coalesce` cae a `e.creado` para las ediciones sin ningún ejemplar, que existen:
 * son las huérfanas que lista la pantalla de mantenimiento.
 */
const ENTRO = sql`coalesce(max(ej.creado), e.creado)`;

/**
 * Las ediciones de una faceta, con la MISMA forma que devuelve `buscarTexto`,
 * para que la tarjeta de resultado sea una sola en toda la aplicación.
 *
 * No reutiliza `buscarTexto`: esa función está construida sobre
 * `plainto_tsquery` y devuelve [] con texto vacío, que es lo contrario de lo
 * que hace falta acá. `puntuacion` va en 0 porque hojear no ordena por
 * relevancia.
 *
 * El orden por defecto es alfabético. `recientes` es lo último que entró primero:
 * sirve para «¿qué acabo de escanear?» y para ver qué trajo la última importación.
 */
/**
 * Un libro tal como sale de una consulta por dónde está: la copia, no la obra.
 *
 * Dos copias del mismo título en dos estantes son DOS de estos, con el mismo
 * `edicionId` y distinto `ejemplarId`. Es la única lista de Explorar cuya
 * unidad no es la edición, y la única que puede repetir un título.
 */
export type EjemplarFiltrado = ResultadoBusqueda & {
  ejemplarId: number;
  sitioNombre: string;
  localizacionNombre: string;
};

/**
 * La condición de localización aplicada al ejemplar `ej` que se está listando,
 * y no con un `exists` sobre la edición.
 *
 * Hacen falta las dos: el `exists` de `dondeDe` decide QUÉ EDICIONES entran, y
 * ésta decide CUÁLES DE SUS COPIAS se dibujan. Sin ésta, filtrar por «estante
 * 1» traería también la copia que está en el altillo, porque su edición sí
 * cumple.
 *
 * Varios valores van en OR, como en toda faceta.
 */
function ejemplarEnLugar(filtros: Filtro[]): SQL {
  const lugares = filtros.filter((f) => f.campo === 'localizacion');
  if (lugares.length === 0) return sql`true`;

  const partes = lugares.map((f) => {
    const donde = analizarDonde(f.valor);
    if (donde.sitioId !== undefined) return sql`ej.sitio_id = ${donde.sitioId}`;
    if (donde.localizacionId !== undefined) return sql`s.localizacion_id = ${donde.localizacionId}`;
    // Un valor ilegible no puede descartarse: descartarlo AMPLIARÍA el grupo.
    return sql`false`;
  });
  return sql`(${sql.join(partes, sql` or `)})`;
}

/**
 * Los EJEMPLARES que quedan con los filtros puestos, uno por copia.
 *
 * Es la lista que Explorar dibuja cuando hay un filtro de localización, y la
 * razón de que exista: con una lista de ediciones, la segunda copia de un libro
 * —la que está en la otra casa— no tiene dónde mostrarse.
 *
 * El `join` a `sitio` es interno y no `left`: sin sitio no hay dónde, y esta
 * consulta es justamente la de dónde está cada cosa.
 */
export async function ejemplaresFiltrados(
  filtros: Filtro[], p: Pagina = {}, orden: OrdenResultados = 'titulo'
): Promise<EjemplarFiltrado[]> {
  const { limite, desplazamiento } = acotar(p);
  const porOrden = orden === 'recientes'
    ? sql`ej.creado desc, ej.id desc`
    : sql`e.titulo_norm asc, l.nombre asc, s.orden asc, ej.id asc`;

  const filas = await db.execute(sql`
    select
      ej.id                                       as "ejemplarId",
      e.id                                        as "edicionId",
      e.obra_id                                   as "obraId",
      e.titulo                                    as titulo,
      e.idioma                                    as idioma,
      e.anio                                      as anio,
      s.nombre                                    as "sitioNombre",
      l.nombre                                    as "localizacionNombre",
      coalesce((
        select string_agg(distinct a.nombre, ', ')
        from obra_autor oa join autor a on a.id = oa.autor_id
        where oa.obra_id = e.obra_id
      ), '')                                      as autores,
      (ej.tipo = 'fisico')                        as "tieneFisico",
      (ej.tipo = 'digital')                       as "tieneDigital",
      (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada"
    from ejemplar ej
    join sitio s on s.id = ej.sitio_id
    join localizacion l on l.id = s.localizacion_id
    join edicion e on e.id = ej.edicion_id
    where ${dondeDe(filtros)} and ${ejemplarEnLugar(filtros)}
    order by ${porOrden}
    limit ${limite} offset ${desplazamiento}
  `);

  return filas.map((f) => ({
    ejemplarId: Number(f.ejemplarId),
    edicionId: Number(f.edicionId),
    obraId: Number(f.obraId),
    titulo: String(f.titulo),
    idioma: String(f.idioma),
    autores: String(f.autores ?? ''),
    anio: f.anio === null ? null : Number(f.anio),
    puntuacion: 0,
    tieneFisico: f.tieneFisico === true,
    tieneDigital: f.tieneDigital === true,
    tienePortada: f.tienePortada === true,
    sitioNombre: String(f.sitioNombre),
    localizacionNombre: String(f.localizacionNombre)
  }));
}

/** Cuántas COPIAS quedan. La pareja de `ejemplaresFiltrados`, para paginar. */
export async function contarEjemplaresFiltrados(filtros: Filtro[]): Promise<number> {
  const filas = await db.execute(sql`
    select count(*) as n
    from ejemplar ej
    join sitio s on s.id = ej.sitio_id
    join edicion e on e.id = ej.edicion_id
    where ${dondeDe(filtros)} and ${ejemplarEnLugar(filtros)}
  `);
  return Number(filas[0]?.n ?? 0);
}

export async function edicionesFiltradas(
  filtros: Filtro[], p: Pagina = {}, orden: OrdenResultados = 'titulo'
): Promise<ResultadoBusqueda[]> {
  const donde = dondeDe(filtros);
  const { limite, desplazamiento } = acotar(p);
  // El desempate por id descendente en `recientes` no es decorativo: una importación
  // entera comparte el segundo, así que sin él el orden dentro de un lote de 2000
  // libros lo decide el planificador y cambia entre páginas — la misma edición podría
  // salir en la página 1 y en la 2, y otra en ninguna.
  const porOrden = orden === 'recientes'
    ? sql`${ENTRO} desc, e.id desc`
    : sql`e.titulo_norm asc, e.id asc`;

  const filas = await db.execute(sql`
    select
      e.id                                        as "edicionId",
      e.obra_id                                   as "obraId",
      e.titulo                                    as titulo,
      e.idioma                                    as idioma,
      e.anio                                      as anio,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
      bool_or(ej.tipo = 'fisico')                 as "tieneFisico",
      bool_or(ej.tipo = 'digital')                as "tieneDigital",
      (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada"
    from edicion e
    left join obra_autor oa on oa.obra_id = e.obra_id
    left join autor a on a.id = oa.autor_id
    left join ejemplar ej on ej.edicion_id = e.id
    where ${donde}
    group by e.id
    order by ${porOrden}
    limit ${limite} offset ${desplazamiento}
  `);

  return filas.map((f) => ({
    edicionId: Number(f.edicionId),
    obraId: Number(f.obraId),
    titulo: String(f.titulo),
    idioma: String(f.idioma),
    autores: String(f.autores ?? ''),
    anio: f.anio === null ? null : Number(f.anio),
    puntuacion: 0,
    tieneFisico: f.tieneFisico === true,
    tieneDigital: f.tieneDigital === true,
    tienePortada: f.tienePortada === true
  }));
}

export async function contarFiltradas(filtros: Filtro[]): Promise<number> {
  const filas = await db.execute(sql`
    select count(*) as n from edicion e where ${dondeDe(filtros)}
  `);
  return Number(filas[0]?.n ?? 0);
}

/**
 * La obra de un libro cualquiera de los que quedaron, o null si no quedó
 * ninguno. Es «Al azar»: con 2000 libros y ninguna gana en particular, es la
 * salida más honesta del catálogo.
 *
 * Respeta los filtros puestos a propósito — al azar DENTRO de lo que se está
 * mirando, no del catálogo entero: si alguien acotó a «Filosofía en francés»,
 * un libro de cocina en inglés no es una respuesta a lo que preguntó.
 *
 * `order by random()` ordena la tabla entera para devolver una fila, y con
 * ~2000 ediciones eso es intrascendente. Con dos órdenes de magnitud más habría
 * que cambiarlo por un salteo sobre el conteo.
 */
export async function unaAlAzar(filtros: Filtro[]): Promise<number | null> {
  const filas = await db.execute(sql`
    select e.obra_id as "obraId" from edicion e
    where ${dondeDe(filtros)}
    order by random() limit 1
  `);
  return filas[0] ? Number(filas[0].obraId) : null;
}
