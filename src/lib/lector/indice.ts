/**
 * El índice del libro, aplanado para el riel.
 *
 * Vive fuera del componente porque es lógica pura y porque conviene poder
 * probarla: la versión anterior trataba el índice como una lista cuando foliate
 * lo entrega como ÁRBOL (`epub.js:325` y `epub.js:357` construyen
 * `{ label, href, subitems }`), y eso escondía los capítulos de cualquier libro
 * con partes.
 */

/** Lo que entrega `book.toc`. Los tres campos son opcionales en la práctica. */
export type NodoToc = { label?: string; href?: string; subitems?: NodoToc[] | null };

/** Un renglón ya listo para pintar. `nivel` sangra los hijos. */
export type ItemIndice = { clave: string; label: string; href: string; nivel: number };

/**
 * Aplana el árbol en profundidad, conservando el orden de lectura.
 *
 * **La clave es la posición y no el `href`**, y esa es la mitad del arreglo: dos
 * entradas del índice pueden apuntar al mismo fichero —el encabezado de una
 * parte y su primer capítulo, sin fragmento que los distinga, que es un caso
 * corriente— y una clave repetida en un `{#each}` de Svelte 5 es
 * `each_key_duplicate` y una lista corrupta.
 *
 * Los nodos sin `href` o sin `label` se saltan pero se recorren igual: hay
 * índices donde el encabezado de una parte es solo un rótulo sin destino, y sus
 * capítulos sí lo tienen.
 */
export function aplanarIndice(nodos: NodoToc[] | null | undefined): ItemIndice[] {
  const salida: ItemIndice[] = [];

  const recorrer = (lista: NodoToc[] | null | undefined, nivel: number) => {
    for (const n of lista ?? []) {
      if (n.href && n.label) {
        salida.push({ clave: String(salida.length), label: n.label, href: n.href, nivel });
      }
      // Los hijos bajan un nivel aunque el padre no se haya pintado: la sangría
      // refleja la estructura del libro, no cuántos renglones sobrevivieron.
      recorrer(n.subitems, nivel + 1);
    }
  };

  recorrer(nodos, 0);
  return salida;
}

/**
 * Si el índice que trae el EPUB sirve de algo.
 *
 * Menos de dos entradas no es un índice: es un enlace. «Odisea» devuelve una
 * sola —«Inicio»— y con eso el botón «Índice» abre un panel inútil. Pasa a
 * menudo: los libros de dominio público suelen venir sin `toc` de verdad.
 */
export function indiceUtil(items: ItemIndice[]): boolean {
  return items.length >= 2;
}

/**
 * Un rótulo legible a partir de la ruta de una sección del spine.
 *
 * Es el último recurso, para cuando la sección todavía no se cargó o no tiene
 * ningún encabezado. Vale más «Capitulo 07» que «OEBPS/Text/ch07.xhtml», y vale
 * mucho más que un número de orden a secas.
 */
export function rotuloDesdeRuta(href: string, posicion: number): string {
  const archivo = (href.split('/').pop() ?? '').split(/[?#]/)[0];
  const sinExtension = archivo.replace(/\.[a-z0-9]+$/i, '');
  const limpio = sinExtension
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limpio) return `Sección ${posicion + 1}`;
  // Mayúscula inicial y nada más: no se toca el resto por si el nombre del
  // fichero YA es el título («La Odisea» en vez de «la-odisea»).
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

/**
 * El primer encabezado de un documento de sección, o null.
 *
 * Recibe el documento y no el HTML porque es lo que foliate entrega en su
 * evento `load`, que es el único sitio donde se puede mirar dentro de una
 * sección sin volver a parsearla.
 *
 * El parámetro se tipa por lo ÚNICO que se le pide y no como `Document`: así
 * este módulo no arrastra el DOM y se puede probar en Node, que es la mitad del
 * motivo de que la lógica del índice viva fuera del componente.
 */
export function rotuloDesdeDocumento(
  doc: { querySelector(selector: string): { textContent?: string | null } | null }
): string | null {
  const h = doc.querySelector('h1, h2, h3, h4, h5, h6');
  const texto = h?.textContent?.replace(/\s+/g, ' ').trim();
  return texto ? texto : null;
}

/**
 * El índice de respaldo: una entrada por sección del spine.
 *
 * Se usa cuando el EPUB no trae uno aprovechable. Los rótulos arrancan
 * derivados de la ruta y se van mejorando con el primer encabezado real de cada
 * sección a medida que el lector las abre — cargar las treinta de golpe para
 * poner un título sería parsear el libro entero antes de la primera página.
 *
 * `href` es la ruta de la sección tal cual: `view.goTo` la resuelve igual que
 * las del `toc`.
 */
export function derivarIndiceDelSpine(
  secciones: { id?: string | null; href?: string | null }[] | null | undefined
): ItemIndice[] {
  const salida: ItemIndice[] = [];
  for (const s of secciones ?? []) {
    // `id` primero: en `epub.js:988` una sección del spine se construye con
    // `id: item.href`, o sea que su identificador ES la ruta. `href` queda como
    // alternativa por si otro formato —MOBI, FB2— la expone con ese nombre.
    const href = s?.id ?? s?.href;
    if (!href) continue;
    salida.push({
      clave: String(salida.length),
      label: rotuloDesdeRuta(href, salida.length),
      href,
      nivel: 0
    });
  }
  return salida;
}
