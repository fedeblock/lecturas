// Artículos iniciales en los idiomas presentes en la biblioteca:
// español, inglés, francés, italiano y portugués.
const ARTICULO_INICIAL =
  /^(el|la|los|las|un|una|unos|unas|the|a|an|le|les|il|lo|gli|o|os|as)\s+/;

function base(bruto: string): string {
  return bruto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function limpiarPuntuacion(t: string): string {
  return t.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Forma canónica de un título para comparar ediciones.
 *
 * Deliberadamente NO descarta el subtítulo posterior a ':' — hacerlo fundiría
 * "Dune" con "Dune: Messiah". Para esa señal existe tituloSinSubtitulo, que
 * solo alimenta la cola de revisión humana.
 */
export function normalizarTitulo(bruto: string): string {
  let t = base(bruto);
  t = t.replace(/\s*\([^)]*\)\s*$/, '');        // "(Spanish Edition)"
  // El sufijo " by <autor>" solo se descarta si lo que queda delante conserva
  // tres palabras o más. Así "charlie y la fabrica de chocolate by roald dahl"
  // se limpia, pero "stand by me" no se convierte en "stand" y deja de poder
  // fundirse con un libro titulado "Stand".
  const conSufijoAutor = t.match(/^(.*)\s+by\s+[^,;:]+$/);
  if (conSufijoAutor && conSufijoAutor[1].trim().split(/\s+/).length >= 3) {
    t = conSufijoAutor[1];
  }
  t = t.replace(ARTICULO_INICIAL, '');
  return limpiarPuntuacion(t);
}

/** Título sin subtítulo. Solo como señal de revisión, nunca para fundir. */
export function tituloSinSubtitulo(bruto: string): string {
  return normalizarTitulo(bruto.split(':')[0]);
}

/** Convierte "Apellido, Nombre" a "nombre apellido" y limpia acentos. */
export function normalizarAutor(bruto: string): string {
  let a = base(bruto);
  const coma = a.indexOf(',');
  if (coma !== -1) {
    a = `${a.slice(coma + 1)} ${a.slice(0, coma)}`;
  }
  return limpiarPuntuacion(a);
}

function checksum10(nueve: string): string {
  let suma = 0;
  for (let i = 0; i < 9; i++) suma += Number(nueve[i]) * (10 - i);
  const resto = (11 - (suma % 11)) % 11;
  return resto === 10 ? 'X' : String(resto);
}

function checksum13(doce: string): string {
  let suma = 0;
  for (let i = 0; i < 12; i++) suma += Number(doce[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (suma % 10)) % 10);
}

/** Devuelve un ISBN-13 válido y sin separadores, o null. */
export function normalizarIsbn(bruto: string | null | undefined): string | null {
  if (!bruto) return null;
  const s = bruto.toUpperCase().replace(/[^0-9X]/g, '');

  if (s.length === 10) {
    if (checksum10(s.slice(0, 9)) !== s[9]) return null;
    const doce = `978${s.slice(0, 9)}`;
    return doce + checksum13(doce);
  }

  if (s.length === 13) {
    if (!/^\d{13}$/.test(s)) return null;
    return checksum13(s.slice(0, 12)) === s[12] ? s : null;
  }

  return null;
}
