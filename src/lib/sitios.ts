/**
 * Los sitios en grupos, uno por localización, para los `<optgroup>` de un
 * desplegable.
 *
 * Vive acá y no en cada plantilla porque lo usan las dos pantallas que eligen un
 * sitio de destino: «Mover» en la ficha de obra y «a dónde van sus libros» al
 * borrar un sitio. Estaba escrito en la primera y la segunda se olvidó de hacerlo
 * — que es exactamente el defecto que esto cierra.
 *
 * Recorrido lineal y no `Map` con `sort`: la consulta ya viene ordenada por
 * localización, así que alcanza con abrir un grupo cuando el id cambia. Si algún día
 * el orden se rompiera, esto abriría dos grupos con el mismo rótulo — un síntoma
 * visible, y mejor que un reordenamiento silencioso acá que tape que la consulta
 * dejó de ordenar.
 */
export type SitioConLocalizacion = {
  id: number;
  nombre: string;
  localizacionId: number;
  localizacionNombre: string;
};

export type GrupoDeSitios<S extends SitioConLocalizacion> = {
  id: number;
  nombre: string;
  sitios: S[];
};

export function porLocalizacion<S extends SitioConLocalizacion>(
  sitios: readonly S[]
): GrupoDeSitios<S>[] {
  const grupos: GrupoDeSitios<S>[] = [];
  for (const s of sitios) {
    const ultimo = grupos.at(-1);
    if (ultimo?.id === s.localizacionId) ultimo.sitios.push(s);
    else grupos.push({ id: s.localizacionId, nombre: s.localizacionNombre, sitios: [s] });
  }
  return grupos;
}
