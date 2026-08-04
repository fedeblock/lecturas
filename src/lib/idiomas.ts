// Los códigos ISO 639-2 que trae Calibre, en el idioma de la interfaz.
//
// Cubre los seis presentes en esta biblioteca (spa 1593, eng 213, fra 14,
// ita 2, por 2, dan 1) más los vecinos que aparecerían al sumar un libro
// suelto. El fallback es el código crudo: es preferible que se lea «cat» a
// inventar un nombre para un idioma que no está mapeado.
//
// Ojo: esto nombra el idioma, que es interfaz. Los TÍTULOS y las sinopsis se
// muestran siempre tal cual llegan, en su idioma original.
const NOMBRES: Record<string, string> = {
  spa: 'Español',
  eng: 'Inglés',
  fra: 'Francés',
  fre: 'Francés',
  ita: 'Italiano',
  por: 'Portugués',
  deu: 'Alemán',
  ger: 'Alemán',
  cat: 'Catalán',
  dan: 'Danés',
  nld: 'Neerlandés',
  dut: 'Neerlandés',
  rus: 'Ruso',
  jpn: 'Japonés',
  lat: 'Latín',
  grc: 'Griego antiguo',
  // Lo declara un adaptador que consultó al proveedor y no obtuvo idioma. Es
  // preferible a inventar español: de `edicion.idioma` depende el emparejamiento
  // de ediciones en `resolver`.
  und: 'Sin determinar'
};

/** El nombre del idioma, o el código tal cual si no está mapeado. */
export function nombreDeIdioma(codigo: string): string {
  return NOMBRES[codigo.toLowerCase()] ?? codigo;
}
