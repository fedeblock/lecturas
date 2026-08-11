/**
 * Dónde viven los avatares.
 *
 * Vive en su propio módulo porque lo necesitan tres sitios —el perfil, la ruta
 * que sirve el fichero y la administración— y la alternativa era repetir la
 * misma lectura de entorno con el mismo mensaje de error en cada uno, que es
 * exactamente cómo `LISTAS_IMAGENES_PATH` acabó faltando en docker-compose y
 * reventando cada página de listas con un 500.
 *
 * Es un volumen aparte del de las listas y NO un caché: se pierde y no se
 * regenera. Entra en la política de respaldo, igual que `/datos/listas`.
 */
export function directorioAvatares(): string {
  const dir = process.env.AVATARES_PATH;
  if (!dir) throw new Error('AVATARES_PATH is missing from the environment.');
  return dir;
}
