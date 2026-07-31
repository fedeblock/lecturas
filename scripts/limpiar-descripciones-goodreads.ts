import { eq, isNotNull } from 'drizzle-orm';
import { db } from '../src/lib/server/db';
import { goodreadsObra } from '../src/lib/server/db/schema';
import { aTextoPlano } from '../src/lib/server/texto';

/**
 * Pasa a texto plano las descripciones de Goodreads que ya están guardadas.
 *
 * Desde ahora `cliente.ts` limpia al guardar, así que toda descripción NUEVA
 * entra sin etiquetas. Las que ya estaban en la base entraron antes de esa
 * decisión: en la base de desarrollo, 5 de 11 traen HTML —la variante
 * `stripped:true` de Goodreads solo existe en `__NEXT_DATA__` y donde no está
 * se guardaba la versión con etiquetas—. Sin esto, esas cinco fichas mostrarían
 * `<br/>` y `<i>` literales, porque la plantilla escapa.
 *
 * La alternativa era esperar a que las filas caduquen y se vuelvan a consultar.
 * Se descartó: son días de fichas mal pintadas y depende de que Goodreads
 * conteste, cuando el arreglo no necesita red — el texto ya está acá.
 *
 * IDEMPOTENTE: `aTextoPlano` sobre texto ya limpio devuelve lo mismo, así que
 * correrlo dos veces no hace nada la segunda. Solo escribe las filas que
 * cambian, para no tocar `consultado` ni inflar el registro de escrituras.
 */
const filas = await db
  .select({ obraId: goodreadsObra.obraId, descripcion: goodreadsObra.descripcion })
  .from(goodreadsObra)
  .where(isNotNull(goodreadsObra.descripcion));

let cambiadas = 0;
for (const fila of filas) {
  const limpia = aTextoPlano(fila.descripcion!);
  if (limpia === fila.descripcion) continue;

  // Una descripción que era SOLO etiquetas queda vacía: eso es `null`, no una
  // cadena vacía, que la ficha pintaría como un párrafo en blanco.
  await db
    .update(goodreadsObra)
    .set({ descripcion: limpia || null })
    .where(eq(goodreadsObra.obraId, fila.obraId));
  cambiadas += 1;
}

console.log(
  cambiadas === 0
    ? `Nada que limpiar: las ${filas.length} descripciones ya estaban en texto plano.`
    : `Limpiadas ${cambiadas} de ${filas.length} descripciones.`
);
process.exit(0);
