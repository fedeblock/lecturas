/**
 * El análisis de una consulta de búsqueda: separa los prefijos `campo:valor`
 * del texto libre.
 *
 * Es un módulo aparte y sin acceso a la base a propósito: es la única parte de
 * la búsqueda que tiene lógica propia, y así se puede probar con una tabla de
 * casos en vez de contra Postgres.
 */

/** Los campos que se pueden acotar con un prefijo. */
export type Campo = 'autor' | 'titulo' | 'editorial' | 'etiqueta' | 'idioma' | 'anio';

export type Filtros = {
  /** Lo que no llevaba prefijo. Va al índice de texto completo. */
  texto: string;
  autor?: string;
  titulo?: string;
  editorial?: string;
  etiqueta?: string;
  idioma?: string;
  anio?: number;
  anioDesde?: number;
  anioHasta?: number;
  formato?: 'fisico' | 'digital';
  /**
   * Dónde está el ejemplar. Uno de los dos, nunca los dos: el selector es un
   * único desplegable donde la casa entera y cada uno de sus sitios son
   * opciones hermanas.
   *
   * **No son campos del lenguaje de consulta**, a diferencia de los de arriba:
   * viajan por la URL y `componerConsulta` no los emite. La consecuencia es que
   * la «consulta equivalente» no los lleva y copiar ese texto pierde el filtro
   * —copiar la URL no—. Es deliberado: meterlos en el lenguaje obligaría a
   * resolver nombres con espacios y comillas contra dos tablas, para un filtro
   * que hoy alcanza a 7 ejemplares.
   */
  localizacionId?: number;
  sitioId?: number;
};

/**
 * Los prefijos aceptados, en español y en inglés.
 *
 * Los dos idiomas y no uno: la interfaz es española, pero quien viene de
 * Calibre o de Goodreads ya tiene la sintaxis inglesa en los dedos, y no
 * debería tener que acordarse de en qué idioma está este buscador.
 *
 * Se comparan sin acentos y en minúsculas, así que `Año:` y `anio:` entran los
 * dos por la misma puerta.
 */
const PREFIJOS: Record<string, Campo> = {
  autor: 'autor',
  author: 'autor',
  titulo: 'titulo',
  title: 'titulo',
  editorial: 'editorial',
  publisher: 'editorial',
  etiqueta: 'etiqueta',
  tag: 'etiqueta',
  idioma: 'idioma',
  language: 'idioma',
  lang: 'idioma',
  anio: 'anio',
  ano: 'anio',
  year: 'anio'
};

function normalizar(clave: string): string {
  return clave.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Parte la consulta en trozos respetando las comillas, para que
 * `editorial:"Fondo de Cultura"` llegue entero en vez de partirse en tres.
 *
 * Se aceptan las comillas dentro del valor (`autor:"García Márquez"`) y
 * envolviendo el par entero (`"autor:García Márquez"`), porque un teclado de
 * teléfono pone la comilla donde le parece.
 */
function trozos(cruda: string): string[] {
  const salida: string[] = [];
  let actual = '';
  let enComillas = false;

  for (const c of cruda) {
    if (c === '"') {
      enComillas = !enComillas;
      continue;
    }
    if (!enComillas && /\s/.test(c)) {
      if (actual) salida.push(actual);
      actual = '';
      continue;
    }
    actual += c;
  }
  if (actual) salida.push(actual);
  return salida;
}

/**
 * Analiza una consulta cruda.
 *
 * Un prefijo desconocido NO es un error: `http://ejemplo.com` o `nota:algo` se
 * buscan como texto tal cual. Rechazar la consulta obligaría a explicar una
 * sintaxis que nadie pidió aprender, y buscar dos puntos literales es
 * legítimo.
 *
 * Un prefijo repetido gana el último: escribir `autor:borges autor:cortazar`
 * es casi siempre corregirse a mitad de frase, no pedir los dos.
 */
export function analizarConsulta(cruda: string): Filtros {
  const filtros: Filtros = { texto: '' };
  const libres: string[] = [];

  for (const trozo of trozos(cruda)) {
    const corte = trozo.indexOf(':');
    if (corte <= 0) {
      libres.push(trozo);
      continue;
    }

    const campo = PREFIJOS[normalizar(trozo.slice(0, corte))];
    const valor = trozo.slice(corte + 1).trim();
    if (!campo || !valor) {
      libres.push(trozo);
      continue;
    }

    if (campo === 'anio') {
      // `anio:1990-1999` es un rango; `anio:1995` un año suelto. El guion se
      // escribe sin espacios porque con espacios ya se habría partido en dos.
      const rango = /^(\d{1,6})\s*-\s*(\d{1,6})$/.exec(valor);
      if (rango) {
        filtros.anioDesde = Number(rango[1]);
        filtros.anioHasta = Number(rango[2]);
      } else if (/^\d{1,6}$/.test(valor)) {
        filtros.anio = Number(valor);
      } else {
        // `anio:mil novecientos` no es un año: se busca como texto en vez de
        // descartarlo en silencio.
        libres.push(trozo);
      }
      continue;
    }

    filtros[campo] = valor;
  }

  filtros.texto = libres.join(' ').trim();
  return filtros;
}

/**
 * Vuelve a componer la consulta a partir de los filtros.
 *
 * Sirve para que el formulario avanzado y la caja de texto sean la MISMA cosa:
 * lo que se elige en los desplegables se escribe en la caja, así que la
 * consulta siempre se puede copiar, compartir y volver a editar a mano.
 */
export function componerConsulta(f: Filtros): string {
  const partes: string[] = [];
  const conComillas = (v: string) => (/\s/.test(v) ? `"${v}"` : v);

  if (f.autor) partes.push(`autor:${conComillas(f.autor)}`);
  if (f.titulo) partes.push(`titulo:${conComillas(f.titulo)}`);
  if (f.editorial) partes.push(`editorial:${conComillas(f.editorial)}`);
  if (f.etiqueta) partes.push(`etiqueta:${conComillas(f.etiqueta)}`);
  if (f.idioma) partes.push(`idioma:${f.idioma}`);
  if (f.anio) partes.push(`anio:${f.anio}`);
  else if (f.anioDesde && f.anioHasta) partes.push(`anio:${f.anioDesde}-${f.anioHasta}`);

  if (f.texto) partes.push(f.texto);
  return partes.join(' ');
}
