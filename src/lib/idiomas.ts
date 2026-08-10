import { m } from '$lib/paraglide/messages.js';

// Los códigos ISO 639-2 que trae Calibre, en el idioma de la interfaz.
//
// Cubre los seis presentes en esta biblioteca (spa 1593, eng 213, fra 14,
// ita 2, por 2, dan 1) más los vecinos que aparecerían al sumar un libro
// suelto. El fallback es el código crudo: es preferible que se lea «cat» a
// inventar un nombre para un idioma que no está mapeado.
//
// Ojo: esto nombra el idioma, que es interfaz. Los TÍTULOS y las sinopsis se
// muestran siempre tal cual llegan, en su idioma original.
//
// Se descartó `Intl.DisplayNames`, que parecería la respuesta obvia, por dos
// motivos. Uno: estos códigos son ISO 639-2, con variante bibliográfica y
// terminológica —`fre` y `fra`, `ger` y `deu`, las dos legítimas y las dos
// presentes acá— mientras `DisplayNames` espera BCP-47, así que resolvería unos
// y otros no, y el resultado sería una tabla con agujeros impredecibles. Dos: se
// perderían las dos decisiones que este archivo defiende, el fallback al código
// crudo y `und`.
//
// El mapa es de FUNCIONES y no de cadenas, por lo mismo que `FACETAS` usa
// getters: es una constante de módulo, y con los nombres resueltos acá quedaría
// congelado el idioma del primer pedido que importe el archivo.
const NOMBRES: Record<string, () => string> = {
  spa: () => m.idioma_spa(),
  eng: () => m.idioma_eng(),
  fra: () => m.idioma_fra(),
  fre: () => m.idioma_fra(),
  ita: () => m.idioma_ita(),
  por: () => m.idioma_por(),
  deu: () => m.idioma_deu(),
  ger: () => m.idioma_deu(),
  cat: () => m.idioma_cat(),
  dan: () => m.idioma_dan(),
  nld: () => m.idioma_nld(),
  dut: () => m.idioma_nld(),
  rus: () => m.idioma_rus(),
  jpn: () => m.idioma_jpn(),
  lat: () => m.idioma_lat(),
  grc: () => m.idioma_grc(),
  // Lo declara un adaptador que consultó al proveedor y no obtuvo idioma. Es
  // preferible a inventar español: de `edicion.idioma` depende el emparejamiento
  // de ediciones en `resolver`.
  und: () => m.idioma_und()
};

/** El nombre del idioma, o el código tal cual si no está mapeado. */
export function nombreDeIdioma(codigo: string): string {
  return NOMBRES[codigo.toLowerCase()]?.() ?? codigo;
}
