/**
 * Agrupa por localización lo que cuelga de una, para los `<optgroup>` de un
 * desplegable.
 *
 * Sirve para dos cosas distintas y por eso está acá y no en una pantalla: los
 * SITIOS —destinos de «Mover» y de «a dónde van sus libros»— y las PERSONAS —los
 * destinatarios de una recomendación—. En los dos casos el problema es el mismo:
 * «estante 3» y «Ana» se repiten entre casas, y sin el grupo no se sabe cuál es
 * cuál.
 *
 * Estaba escrito dentro de la ficha de obra, y la pantalla de Sitios se olvidó de
 * hacerlo: su desplegable ofrecía una sola localización cuando el servidor ya
 * aceptaba cualquiera. Salió a un módulo por eso.
 *
 * El campo se llama `dentro` y no `sitios` ni `items`: lo que agrupa depende de
 * quién lo llame, y lo único cierto de todos es que están DENTRO de esa
 * localización.
 *
 * Recorrido lineal y no `Map` con `sort`: las consultas ya vienen ordenadas por
 * localización, así que alcanza con abrir un grupo cuando el id cambia. Si algún
 * día ese orden se rompiera, esto abriría dos grupos con el mismo rótulo — un
 * síntoma visible, y mejor que un reordenamiento silencioso acá que tape que la
 * consulta dejó de ordenar.
 */
export type EnLocalizacion = {
  localizacionId: number;
  localizacionNombre: string;
};

export type GrupoDeLocalizacion<T extends EnLocalizacion> = {
  id: number;
  nombre: string;
  dentro: T[];
};

export function porLocalizacion<T extends EnLocalizacion>(
  cosas: readonly T[]
): GrupoDeLocalizacion<T>[] {
  const grupos: GrupoDeLocalizacion<T>[] = [];
  for (const cosa of cosas) {
    const ultimo = grupos.at(-1);
    if (ultimo?.id === cosa.localizacionId) ultimo.dentro.push(cosa);
    else {
      grupos.push({ id: cosa.localizacionId, nombre: cosa.localizacionNombre, dentro: [cosa] });
    }
  }
  return grupos;
}
