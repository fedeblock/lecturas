import { db } from '../../src/lib/server/db';
import {
  hogar, usuario, ubicacion, obra, edicion, autor, obraAutor, ejemplar
} from '../../src/lib/server/db/schema';
import { hashearPassword } from '../../src/lib/server/auth/password';
import { normalizarTitulo, normalizarAutor } from '../../src/lib/server/catalogo/normalizar';

// Se llama desde el globalSetup de Playwright, con DATABASE_URL ya apuntando
// a lecturas_e2e (ver global-setup.ts). Usa el mismo `db` que usaría la app:
// así el seed y el servidor bajo prueba comparten exactamente la misma base.
export async function sembrarE2E() {
  const [casa] = await db.insert(hogar).values({ nombre: 'Casa de Fede' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'fede@ejemplo.com',
    hashPassword: await hashearPassword('secreto123'), rol: 'admin', hogarId: casa.id
  }).returning();
  await db.insert(ubicacion).values({ hogarId: casa.id, nombre: 'Living, estante 3' });

  // Sembrado directo con obra/edición (no vía /obra/nueva, que no tiene
  // campo de sinopsis) para que el spec "la búsqueda encuentra por
  // sinopsis" tenga algo real que probar. El título elegido no contiene
  // ninguna de las palabras que ese spec busca: si el resultado viniera del
  // título en vez de la sinopsis, la prueba pasaría igual con la búsqueda
  // de sinopsis completamente rota — que es exactamente el falso verde que
  // este seed corrige.
  //
  // 'fantástico' se guarda con tilde y se busca como 'fantastico' (sin
  // tilde): esto ejercita, a través del stack HTTP real, la configuración
  // 'espanol_sin_acentos' de la Task 13 (migración 0009) — nada más en la
  // suite E2E la ejercitaba de punta a punta. 'Macondo' acompaña sin tilde,
  // en el mismo espíritu que el fixture ya probado en
  // tests/integracion/busqueda.test.ts.
  const tituloSinopsis = 'Crónicas de un pueblo lejano';
  const [obraSinopsis] = await db.insert(obra).values({
    tituloCanonico: tituloSinopsis,
    tituloNorm: normalizarTitulo(tituloSinopsis)
  }).returning();

  const nombreAutorSinopsis = 'Elena Ríos';
  const [autorSinopsis] = await db.insert(autor).values({
    nombre: nombreAutorSinopsis,
    nombreNorm: normalizarAutor(nombreAutorSinopsis)
  }).returning();
  await db.insert(obraAutor).values({ obraId: obraSinopsis.id, autorId: autorSinopsis.id, orden: 0 });

  const [edicionSinopsis] = await db.insert(edicion).values({
    obraId: obraSinopsis.id,
    titulo: tituloSinopsis,
    tituloNorm: normalizarTitulo(tituloSinopsis),
    idioma: 'spa',
    sinopsis: 'Un recorrido por Macondo y otros pueblos fantásticos de la memoria colectiva.'
  }).returning();

  await db.insert(ejemplar).values({
    edicionId: edicionSinopsis.id,
    propietarioId: fede.id,
    tipo: 'fisico'
  });
}
