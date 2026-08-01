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
