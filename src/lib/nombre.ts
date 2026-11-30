/**
 * El nombre con el que se presenta una instalación.
 *
 * El proyecto se llama Lecturas; cada casa puede ponerle el suyo con
 * `NOMBRE_APP`. Vale para lo que se ve y se envía, nunca para identificadores
 * internos: la base, los contenedores y las rutas no cambian con el nombre.
 */
export const NOMBRE_POR_DEFECTO = 'Lecturas';

const MAXIMO = 40;

export function nombreDeInstalacion(valor: string | null | undefined): string {
  const limpio = (valor ?? '').replace(/\s+/g, ' ').trim().slice(0, MAXIMO);
  return limpio || NOMBRE_POR_DEFECTO;
}

/**
 * La marca en dos tonos: en un nombre compuesto («CasaLibros») la primera parte
 * va apagada y el resto en tinta plena. Cualquier otro va entero.
 */
export function partirMarca(nombre: string): { apagado: string; pleno: string } {
  const partes = /^(\p{Lu}\p{Ll}+)(\p{Lu}\p{Ll}+)$/u.exec(nombre);
  return partes ? { apagado: partes[1], pleno: partes[2] } : { apagado: '', pleno: nombre };
}
