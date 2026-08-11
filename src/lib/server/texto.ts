/*
 * i18n-resuelto: acá no hay interfaz.
 *
 * Lo que el contador ve son nombres de entidades HTML —`ldquo`, `ndash`— que
 * son sintaxis del formato, no texto que alguien lea.
 */
/**
 * Convertir HTML de terceros a texto plano.
 *
 * Vive acá y no en `calibre/leer-metadata.ts`, donde nació, porque ya no es
 * cosa de Calibre: las sinopsis de Calibre y las descripciones de Goodreads
 * llegan las dos con etiquetas y se limpian igual. Y `leer-metadata.ts`
 * importa `better-sqlite3` en su primera línea, así que dejarlo ahí obligaba
 * al cliente de Goodreads —que solo habla HTTP— a arrastrar un módulo nativo
 * de SQLite para poder quitar un `<br/>`.
 */

// Las entidades nombradas que aparecen de verdad en la biblioteca (medidas
// sobre las 2001 sinopsis reales) más las cuatro que cualquier escapado
// produce. Una entidad que no esté acá se deja tal cual: es preferible que
// se vea "&euro;" a inventar un carácter.
const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  // El espacio duro se convierte en espacio normal a propósito: guardarlo
  // como U+00A0 haría que el colapso de espacios de abajo lo dejara pasar y
  // que un copiar/pegar de la ficha arrastrara un carácter invisible.
  nbsp: ' ',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  mdash: '—', ndash: '–', hellip: '…'
};

// Un solo `replace` con función, no una cadena de reemplazos: encadenarlos
// decodifica dos veces ("&amp;lt;" acabaría siendo "<" en vez de "&lt;").
function decodificarEntidades(texto: string): string {
  return texto.replace(/&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);/g, (todo, cuerpo: string) => {
    if (cuerpo[0] === '#') {
      const punto = cuerpo[1] === 'x' || cuerpo[1] === 'X'
        ? Number.parseInt(cuerpo.slice(2), 16)
        : Number.parseInt(cuerpo.slice(1), 10);
      // Los puntos de código inválidos (fuera de rango o sustitutos sueltos)
      // harían reventar fromCodePoint: se deja la entidad tal cual.
      if (!Number.isInteger(punto) || punto < 1 || punto > 0x10ffff) return todo;
      if (punto >= 0xd800 && punto <= 0xdfff) return todo;
      return String.fromCodePoint(punto);
    }
    return ENTIDADES[cuerpo.toLowerCase()] ?? todo;
  });
}

/**
 * Convierte una sinopsis de Calibre a texto plano conservando los párrafos.
 *
 * 1031 de las 2001 sinopsis de la biblioteca real vienen con HTML (`<p>`,
 * `<i>`, `<br>`) y el resto en texto plano. La ficha las pinta con `{e.sinopsis}`,
 * que Svelte escapa, así que sin esta limpieza el lector ve las etiquetas.
 *
 * Se arregla al LEER y no al pintar: `{@html}` sobre metadatos que Calibre
 * pudo raspar de cualquier sitio abriría una superficie de XSS que una app
 * familiar no necesita, y limpiando acá el dato queda bien en todos lados
 * —búsqueda, exportaciones, futuras pantallas— y no solo en la ficha.
 *
 * No afecta al índice de búsqueda: el parser de Postgres ya descartaba las
 * etiquetas (`to_tsvector('espanol_sin_acentos','<p>El libro <i>Divergente</i></p>')`
 * da `'divergent' 'libr'`). Esto es limpieza del dato y presentación.
 *
 * Devuelve cadena vacía cuando no queda texto; quien la llama decide si eso
 * es `null` en la base.
 */
export function aTextoPlano(html: string): string {
  const conSaltos = html
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    // Los cierres de bloque son el final de un párrafo.
    .replace(/<\/(?:p|div|li|ul|ol|h[1-6]|blockquote|section|article|tr|table|pre)\s*>/gi, '\n')
    // …y estos tres abren uno: sin el salto de apertura, los 1635 `<li>` de
    // la biblioteca real quedarían pegados unos con otros en una sola línea.
    .replace(/<(?:li|hr|tr)\b[^>]*>/gi, '\n')
    // El resto de etiquetas se quita. Se exige una letra tras el `<` para no
    // comerse una comparación en prosa ("si a < b and c > d entonces"), que
    // un `<[^>]*>` borraría entera.
    .replace(/<\/?[a-zA-Z][^>]*>/g, '');

  return decodificarEntidades(conSaltos)
    // Espacios (ya sin  , que se decodificó a espacio normal) colapsados
    // sin tocar los saltos de línea.
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
