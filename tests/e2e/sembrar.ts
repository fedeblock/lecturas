import { db } from '../../src/lib/server/db';
import {
  localizacion, usuario, sitio, obra, edicion, autor, obraAutor, ejemplar, tag, edicionTag,
  goodreadsObra
} from '../../src/lib/server/db/schema';
import { hashearPassword } from '../../src/lib/server/auth/password';
import { normalizarTitulo, normalizarAutor } from '../../src/lib/server/catalogo/normalizar';

// Se llama desde el globalSetup de Playwright, con DATABASE_URL ya apuntando
// a lecturas_e2e (ver global-setup.ts). Usa el mismo `db` que usaría la app:
// así el seed y el servidor bajo prueba comparten exactamente la misma base.
export async function sembrarE2E() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa de Fede' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'fede@ejemplo.com',
    hashPassword: await hashearPassword('secreto123'), rol: 'admin', localizacionId: casa.id
  }).returning();
  await db.insert(sitio).values({ localizacionId: casa.id, nombre: 'Living, estante 3' });

  // UNA CUENTA POR FICHERO que cambie el tema, y no es capricho.
  //
  // `usuario.tema` es una preferencia de la CUENTA, así que dos ficheros que la
  // cambian sobre la misma cuenta se pisan: Playwright paraleliza por fichero, y se
  // vio fallar «siempre claro» con `aria-pressed="false"` porque otro fichero había
  // dejado el tema en «noche» entre el POST y la aserción. No es un defecto del
  // producto ni algo que se arregle esperando más: es estado compartido y mutable.
  //
  // Las dos son admin y de la misma localización que Fede, así que las pantallas se
  // comportan igual: lo único que cambia es de quién es la fila que se escribe.
  // `usuario.idioma` es exactamente el mismo caso que `tema` y por eso tiene su
  // propia cuenta: `idioma-en-ingles.spec.ts` la cambia a mitad de una prueba
  // para comprobar que la columna le gana al navegador, y dejarla cambiada sobre
  // Fede haría que la prueba siguiente —que espera la app en inglés— viera la app
  // en castellano. Se vio fallar así, y el síntoma engaña: dice «no encuentro el
  // enlace Browse», que se lee como un problema de traducción y no de estado
  // compartido.
  for (const [nombre, email] of [
    ['Paleta', 'paleta@ejemplo.com'],
    ['Riel', 'riel@ejemplo.com'],
    ['Lang', 'idioma@ejemplo.com'],
    ['OPDS Perfil', 'opds-perfil@ejemplo.com'],
    ['OPDS HTTP', 'opds-http@ejemplo.com']
  ]) {
    await db.insert(usuario).values({
      nombre, email,
      hashPassword: await hashearPassword('secreto123'), rol: 'admin', localizacionId: casa.id
    });
  }

  // La cuenta que RECIBE las recomendaciones, por la misma regla: una
  // recomendación aparece en el inicio de quien la recibe, así que mandarle una a
  // Fede —o a Riel, cuyo fichero recorre el inicio contando enlaces— le cambiaría
  // la pantalla a otro fichero. Es `miembro` y no admin a propósito: recomendar no
  // es una función de administración.
  await db.insert(usuario).values({
    nombre: 'Recomendada', email: 'recomendada@ejemplo.com',
    hashPassword: await hashearPassword('secreto123'), localizacionId: casa.id
  });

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

  // Año, editorial y etiquetas van solo en esta edición: son los cuatro
  // metadatos que la ficha vuelve navegables, y tenerlos en un único libro
  // hace que cada faceta de Explorar tenga exactamente un resultado esperado.
  const [edicionSinopsis] = await db.insert(edicion).values({
    obraId: obraSinopsis.id,
    titulo: tituloSinopsis,
    tituloNorm: normalizarTitulo(tituloSinopsis),
    idioma: 'spa',
    editorial: 'Editorial del Sur',
    anio: 1994,
    sinopsis: 'Un recorrido por Macondo y otros pueblos fantásticos de la memoria colectiva.'
  }).returning();

  for (const nombre of ['Novela', 'Realismo mágico']) {
    const [t] = await db.insert(tag).values({ nombre }).returning();
    await db.insert(edicionTag).values({ edicionId: edicionSinopsis.id, tagId: t.id });
  }

  await db.insert(ejemplar).values({
    edicionId: edicionSinopsis.id,
    propietarioId: fede.id,
    tipo: 'fisico'
  });

  // Un libro con tres formatos, como El castillo de los Cárpatos en la
  // biblioteca real — el único de los 2056 que tiene tres. Es el caso que
  // justifica el selector: con un solo enlace, quien pulsaba "Descargar"
  // recibía el primer formato de la lista y no podía elegir otro.
  //
  // El EPUB va con `bytes: null` a propósito: así esta prueba también cubre
  // el estado en que quedan las 1846 filas migradas hasta el primer sync.
  // El caso común, con tamaño conocido: enlace directo, sin desplegable.
  const tituloUnico = 'Rayuela digital';
  const [obraUnica] = await db.insert(obra).values({
    tituloCanonico: tituloUnico, tituloNorm: normalizarTitulo(tituloUnico)
  }).returning();
  const [edicionUnica] = await db.insert(edicion).values({
    obraId: obraUnica.id, titulo: tituloUnico,
    tituloNorm: normalizarTitulo(tituloUnico), idioma: 'spa'
  }).returning();
  await db.insert(ejemplar).values({
    edicionId: edicionUnica.id, propietarioId: fede.id, tipo: 'digital',
    calibreBookId: 4243, formatos: [{ formato: 'EPUB', bytes: 239899 }]
  });

  const tituloDigital = 'El castillo de los Cárpatos';
  const [obraDigital] = await db.insert(obra).values({
    tituloCanonico: tituloDigital, tituloNorm: normalizarTitulo(tituloDigital)
  }).returning();
  const [edicionDigital] = await db.insert(edicion).values({
    obraId: obraDigital.id, titulo: tituloDigital,
    tituloNorm: normalizarTitulo(tituloDigital), idioma: 'spa',
    // Solo esta edición lleva portada, para que la prueba de la grilla
    // distinga las dos ramas. La ruta no tiene que existir: la prueba mira
    // que se emita el <img>, no que la imagen cargue.
    portadaRuta: 'Julio Verne/El castillo de los Carpatos (4242)/cover.jpg'
  }).returning();
  await db.insert(ejemplar).values({
    edicionId: edicionDigital.id,
    propietarioId: fede.id,
    tipo: 'digital',
    calibreBookId: 4242,
    formatos: [
      { formato: 'EPUB', bytes: null },
      { formato: 'PDF', bytes: 499106 },
      { formato: 'DOC', bytes: 390144 }
    ]
  });

  // La recepción de Goodreads se siembra CACHEADA, y para las tres obras.
  //
  // Es lo que hace la suite determinista: las llamadas a Goodreads salen del
  // servidor dentro de `load`, no del navegador, así que `context.route` de
  // Playwright no las puede interceptar. Sin una fila fresca en caché, abrir
  // cualquier ficha en E2E pegaría a Goodreads de verdad — lento, distinto en
  // cada corrida y maleducado con un tercero.
  //
  // Una obra con datos, para probar que el bloque se pinta; las otras dos sin
  // coincidencia, para probar que no deja hueco ni mensaje.
  await db.insert(goodreadsObra).values([
    {
      obraId: obraSinopsis.id, edicionId: edicionSinopsis.id,
      legacyId: '634003', workId: '1000030', via: 'titulo-autor', estado: 'ok',
      valoracion: 4.02, valoraciones: 61428, resenas: 1520,
      descripcion: 'Una novela del Sprawl.',
      generos: ['Realismo mágico', 'Ficción'],
      // Suma 61.428 —el mismo `valoraciones` de arriba— y su media ponderada da
      // 4,02, que es el `valoracion` de al lado: una siembra incoherente haría
      // pasar una prueba del desglose que en producción fallaría.
      distribucion: [1229, 3686, 11671, 21190, 23652],
      serieTitulo: 'Pueblos lejanos', seriePosicion: '2', paginas: 256
    },
    { obraId: obraUnica.id, estado: 'sin-coincidencia' },
    { obraId: obraDigital.id, estado: 'sin-coincidencia' }
  ]);
}
