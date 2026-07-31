import postgres from 'postgres';
import { aTextoPlano } from '../src/lib/server/texto.ts';

/**
 * Pasa a texto plano las descripciones de Goodreads que ya están guardadas.
 *
 * Desde ahora la fila se escribe limpia —`recepcion.ts` pasa `aTextoPlano` en el
 * upsert—, así que toda descripción NUEVA entra sin etiquetas. Las que ya
 * estaban entraron antes de esa decisión: en producción, 5 de 11 traen HTML —la
 * variante `stripped:true` de Goodreads solo existe en `__NEXT_DATA__` y donde
 * no está se guardaba la versión con etiquetas—. Sin esto, esas cinco fichas
 * muestran `<br/>` y `<i>` literales, porque la plantilla escapa.
 *
 * La alternativa era esperar a que las filas caduquen y se vuelvan a consultar.
 * Se descartó: son días de fichas mal pintadas y depende de que Goodreads
 * conteste, cuando el arreglo no necesita red — el texto ya está acá.
 *
 * SE CONECTA SOLO, sin pasar por `src/lib/server/db`, y por la misma razón que
 * `aplicar-migraciones.ts`: tiene que poder correr DENTRO del contenedor de
 * producción (`docker compose exec web node --experimental-strip-types ...`), y
 * ahí un import de directorio no resuelve —no hay bundler— y las dependencias
 * de desarrollo no viajan en la imagen. `texto.ts` se importa con extensión
 * explícita y no arrastra nada: es una función pura sin imports.
 *
 * IDEMPOTENTE: `aTextoPlano` sobre texto ya limpio devuelve lo mismo, así que
 * la segunda pasada no escribe nada. Solo toca las filas que cambian, para no
 * mover `consultado` ni inflar el registro de escrituras.
 */
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta DATABASE_URL.');

const sql = postgres(url, { max: 1 });

const filas = await sql<{ obra_id: number; descripcion: string }[]>`
  select obra_id, descripcion from goodreads_obra where descripcion is not null
`;

let cambiadas = 0;
for (const fila of filas) {
  const limpia = aTextoPlano(fila.descripcion);
  if (limpia === fila.descripcion) continue;

  // Una descripción que era SOLO etiquetas queda vacía: eso es `null`, no una
  // cadena vacía, que la ficha pintaría como un párrafo en blanco.
  await sql`
    update goodreads_obra set descripcion = ${limpia || null} where obra_id = ${fila.obra_id}
  `;
  cambiadas += 1;
}

console.log(
  cambiadas === 0
    ? `Nada que limpiar: las ${filas.length} descripciones ya estaban en texto plano.`
    : `Limpiadas ${cambiadas} de ${filas.length} descripciones.`
);

await sql.end();
