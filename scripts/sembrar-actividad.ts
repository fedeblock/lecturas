/**
 * Gente de prueba con actividad, para poder mirar los muros.
 *
 * El muro de `/` y el de `/perfil/[id]` se derivan de las tablas de dominio, así
 * que con una sola cuenta no hay nada que mirar: no se ve un préstamo entre dos
 * personas, ni una recomendación dirigida, ni una lista colaborativa, ni que el
 * muro NO filtra por localización. Esto siembra seis cuentas y las hace vivir
 * unos meses.
 *
 * **Es aditivo y reversible.** No borra ni toca nada que ya estuviera en la base:
 * las obras y ediciones que usa son las que hay, y solo las LEE. `limpiar`
 * deshace exactamente lo que `sembrar` puso, y nada más.
 *
 * No reimplementa el alta de cuentas: llama a `crearUsuario`, igual que
 * `scripts/usuarios.ts`, para que el hasheo y la normalización del email vivan en
 * un solo sitio.
 *
 *   npm run sembrar:actividad
 *   npm run sembrar:actividad -- limpiar
 *
 * Las fechas van EXPLÍCITAS y calculadas hacia atrás desde hoy, no con `now()`:
 * un muro donde los veinte hechos son del mismo minuto no deja ver ni el orden,
 * ni las ráfagas, ni «hace 3 meses».
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { cliente, db } from '../src/lib/server/db/index.ts';
import {
  usuario, localizacion, obra, edicion, ejemplar, prestamo,
  lectura, nota, resena, lista, listaItem, recomendacion
} from '../src/lib/server/db/schema/index.ts';
import { crearUsuario } from '../src/lib/server/admin/usuarios.ts';
import { actualizarPerfil } from '../src/lib/server/perfil.ts';

const PASSWORD = 'secreto123';

/**
 * Seis cuentas en CUATRO localizaciones, y eso es parte de la prueba.
 *
 * La localización agrupa SITIOS —«Living, estante 3»— y decide a quién se le
 * puede dar un libro en la mano. No agrupa a los tuyos: la familia son las
 * cuentas, y algunas viven en la casa y otras en sus ciudades por trabajo o
 * estudio. El muro no filtra por localización, y con las seis en «Casa» eso no
 * se podría comprobar mirando.
 */
const PERSONAS = [
  { nombre: 'Marina Suárez', email: 'marina@ejemplo.com', donde: 'Casa',
    bio: 'Lee dos libros a la vez y termina los dos. Nadie sabe cómo.' },
  { nombre: 'Tomás Rey', email: 'tomas@ejemplo.com', donde: 'Casa',
    bio: 'Ensayo, historia, y una novela por año para no perder la costumbre.' },
  { nombre: 'Julia Ferrer', email: 'julia@ejemplo.com', donde: 'consulta',
    bio: 'Abandona sin culpa. Dice que la vida es corta.' },
  { nombre: 'Nico Alvez', email: 'nico@ejemplo.com', donde: 'Rosario',
    bio: 'Se mudó por trabajo y se llevó media biblioteca.' },
  { nombre: 'Clara Bianchi', email: 'clara@ejemplo.com', donde: 'Madrid',
    bio: 'Estudia allá desde marzo. Manda recomendaciones a las tres de la mañana.' },
  { nombre: 'Diego Paz', email: 'diego@ejemplo.com', donde: 'Rosario',
    bio: 'Compra más rápido de lo que lee, y lo sabe.' }
];

const HOY = new Date();

/** Una fecha a N días de hoy, con hora fija para que el orden sea estable. */
function haceDias(dias: number, hora = 11, minuto = 0): Date {
  const d = new Date(HOY);
  d.setDate(d.getDate() - dias);
  d.setHours(hora, minuto, 0, 0);
  return d;
}

/**
 * Un azar REPRODUCIBLE, sembrado con un número fijo.
 *
 * `Math.random` daría un muro distinto en cada corrida, y entonces «mirá el
 * renglón de arriba» dejaría de significar lo mismo entre dos personas que
 * corrieron el script. Con esto, sembrar dos veces la misma base da lo mismo.
 */
function azar(semilla: number) {
  let s = semilla;
  const tirar = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  // Se descartan las diez primeras. Con semillas chicas y cercanas entre sí, el
  // término constante domina la primera vuelta y todas las series arrancan casi
  // igual: la primera versión de esto le dio a las seis personas una ráfaga de
  // exactamente 12 libros, que es justo lo que la variedad tenía que evitar.
  for (let i = 0; i < 10; i++) tirar();
  return tirar;
}

const RESENAS = [
  { puntaje: 5, texto: 'Lo empecé sin ganas y lo terminé en tres días. Me equivoqué de prejuicio.' },
  { puntaje: 4, texto: 'Muy bueno hasta la mitad. Después se le nota el oficio más que las ganas.' },
  { puntaje: 3, texto: null },
  { puntaje: 5, texto: 'De esos que te dejan mirando la pared un rato largo al cerrarlo.' },
  { puntaje: 2, texto: 'No es malo, es que no era para mí. Lo dejo anotado por si a alguien le sirve.' },
  { puntaje: 4, texto: null },
  { puntaje: 5, texto: 'Se lo presté a dos personas y las dos me lo devolvieron subrayado.' },
  { puntaje: 3, texto: 'Le sobran cien páginas y le falta un final.' }
];

const MOTIVOS = [
  'Te va a gustar la primera parte; la segunda la discutimos.',
  'Me acordé de ti en el capítulo cuatro. Léelo y me cuentas.',
  'Es cortito y te va a arruinar la semana, en el buen sentido.',
  'Tú que decías que no leías ensayo: empieza por este.',
  'Lo terminé anoche y necesito que alguien más lo lea para hablarlo.',
  'Insisto con este. Van tres veces que te lo nombro.',
  'No es lo que sueles leer y por eso te lo mando.'
];

const NOTAS_FAMILIA = [
  'La traducción de este es mucho mejor que la otra que teníamos.',
  'Ojo que el mapa del principio tiene un error, el río va al revés.',
  'Este ejemplar tiene la dedicatoria de la abuela en la primera página.'
];

const NOTAS_PRIVADAS = [
  'Anotar esto para el trabajo del jueves.',
  'Volver a la página 210, no entendí nada.'
];

const LISTAS_FAMILIA = [
  'Para el verano', 'Los que hay que releer', 'Regalos posibles',
  'Cortos para semanas largas', 'Empezados y abandonados'
];

const LISTAS_PRIVADAS = ['Cumpleaños de Marina', 'No decirle a nadie'];

type Persona = (typeof PERSONAS)[number];
type Cuenta = { id: number; nombre: string; email: string };

/** Las obras que ya están en el catálogo, con una edición cada una. */
async function catalogo(cuantas: number) {
  const filas = await db.execute(sql`
    select distinct on (o.id) o.id as obra_id, e.id as edicion_id, e.titulo
    from obra o
    join edicion e on e.obra_id = o.id
    order by o.id, e.id
    limit ${cuantas}
  `);
  return filas.map((f) => ({
    obraId: Number(f.obra_id), edicionId: Number(f.edicion_id), titulo: String(f.titulo)
  }));
}

async function localizacionPorNombre(nombre: string): Promise<number> {
  const [ya] = await db.select({ id: localizacion.id }).from(localizacion)
    .where(eq(localizacion.nombre, nombre)).limit(1);
  if (ya) return ya.id;
  const [nueva] = await db.insert(localizacion).values({ nombre }).returning({ id: localizacion.id });
  console.log(`  localización nueva: ${nombre} (${nueva!.id})`);
  return nueva!.id;
}

/** Cuántas obras usa cada persona para su historia. */
const POR_PERSONA = 30;

/** Dos recomendaciones por cuenta, sobre obras que no usa nadie más. */
const PARA_RECOMENDAR = PERSONAS.length * 2;

async function sembrar() {
  /*
    UNA sola lectura del catálogo, y la guarda mira exactamente lo que se va a
    indexar después.

    Antes eran dos consultas —`catalogo(180)` acá y `catalogo(400)` para las
    recomendaciones— y la guarda comprobaba 120 obras mientras el bucle de
    recomendaciones indexaba `librosRec[200 + n]`. Con un catálogo de entre 120 y
    211 obras el script pasaba la guarda, sembraba las seis cuentas enteras y
    recién entonces reventaba con `undefined`, dejando la base a medio sembrar —y
    `sembrar` se niega a correr dos veces, así que había que limpiar y empezar de
    nuevo. Con un solo array, la guarda y el indexado no pueden desincronizarse.
  */
  const NECESARIAS = PERSONAS.length * POR_PERSONA + PARA_RECOMENDAR;
  const todos = await catalogo(NECESARIAS);
  if (todos.length < NECESARIAS) {
    throw new Error(
      `Hacen falta ${NECESARIAS} obras con edición y hay ${todos.length}. ` +
      'Corré un sync de Calibre primero.'
    );
  }
  const libros = todos.slice(0, PERSONAS.length * POR_PERSONA);
  const paraRecomendar = todos.slice(PERSONAS.length * POR_PERSONA);

  /*
    Si ya hay algo sembrado, para y no toca nada.

    Esto NO es idempotente y no puede serlo barato: la actividad de más abajo son
    inserciones sueltas, así que una segunda corrida duplicaría las listas y las
    reseñas y chocaría contra `lectura_abierta_uq`. Antes de eso hay que decidir
    qué se hace con lo de la vuelta anterior, y esa decisión es de quien corre el
    script, no del script.
  */
  const yaHay = await db.select({ email: usuario.email }).from(usuario)
    .where(inArray(usuario.email, PERSONAS.map((p) => p.email)));
  if (yaHay.length > 0) {
    console.error(
      `Ya hay ${yaHay.length} cuentas sembradas (${yaHay.map((u) => u.email).join(', ')}).\n` +
      'Corré `npm run sembrar:actividad -- limpiar` y volvé a sembrar: una segunda\n' +
      'siembra encima duplicaría listas y reseñas, y chocaría contra lectura_abierta_uq.'
    );
    process.exitCode = 1;
    return;
  }

  const cuentas: Cuenta[] = [];
  for (const p of PERSONAS) {
    const localizacionId = await localizacionPorNombre(p.donde);
    const creado = await crearUsuario({
      nombre: p.nombre, email: p.email, password: PASSWORD, rol: 'miembro', localizacionId
    });
    await actualizarPerfil(creado.id, { nombre: p.nombre, bio: p.bio });
    console.log(`  cuenta nueva: ${p.nombre} <${p.email}> en ${p.donde} (${creado.id})`);
    cuentas.push({ id: creado.id, nombre: creado.nombre, email: creado.email });
  }

  // Cada persona trabaja sobre SU tajada de libros, sin solaparse con nadie.
  // Es lo que evita chocar contra `lectura_abierta_uq` y `resena_usuario_obra_uq`
  // sin tener que leer antes de escribir.
  const porPersona = POR_PERSONA;

  for (const [i, cuenta] of cuentas.entries()) {
    const persona = PERSONAS[i]!;
    const mios = libros.slice(i * porPersona, (i + 1) * porPersona);
    const rnd = azar(1000 + i * 37);

    /*
      La historia de cada persona ocupa 35 días, y cada una empieza 45 días
      antes que la anterior: la de Marina termina ayer y la de Diego hace ocho
      meses. El `35` de arranque no es libre: `dia(k)` resta `k` de `inicio` y el
      `k` mayor es 34, así que con menos el evento más reciente caería en el
      futuro.

      `dia(k)` cuenta hacia ADELANTE dentro de esa ventana —`k` más grande es más
      reciente— y por eso los `k` de abajo van creciendo con el relato.

      La primera versión de esto restaba de un `base` que menguaba con el índice,
      y para las últimas personas `base - 95` daba NEGATIVO: `haceDias(-5)` son
      cinco días en el FUTURO. No reventaba nada —`diasEntre` corta en cero y lo
      dibujaba como «hoy»— y por eso hacía falta mirarlo. Con la ventana fija, el
      evento más reciente de cualquiera cae a 5 días de hoy y ninguno se pasa.
    */
    const inicio = 35 + i * 45;
    const dia = (k: number, hora = 11, minuto = 0) => haceDias(inicio - k, hora, minuto);

    console.log(`\n  ${persona.nombre}:`);

    /*
      Una RÁFAGA de altas, más algunas sueltas.

      La ráfaga es lo que el muro colapsa en un renglón —«agregó 14 libros»—, y
      sin al menos una no se puede mirar esa función. Las sueltas van a días de
      distancia para que salgan como altas normales, con su título.
    */
    const cuantosRafaga = 6 + Math.floor(rnd() * 10);
        const enRafaga = mios.slice(0, cuantosRafaga);
    await db.insert(ejemplar).values(enRafaga.map((l, n) => ({
      edicionId: l.edicionId, propietarioId: cuenta.id, tipo: 'fisico' as const,
      // Dentro de la misma ventana de 10 minutos: el minuto los separa, no los
      // parte.
      creado: dia(2, 10, n % 9)
    })));
    console.log(`    ráfaga de ${cuantosRafaga} altas`);

    const sueltos = mios.slice(cuantosRafaga, cuantosRafaga + 3);
    const idsSueltos: number[] = [];
    for (const [n, l] of sueltos.entries()) {
      const [ej] = await db.insert(ejemplar).values({
        edicionId: l.edicionId, propietarioId: cuenta.id, tipo: 'fisico',
        creado: dia(6 + n * 4, 18, 30)
      }).returning({ id: ejemplar.id });
      idsSueltos.push(ej!.id);
    }

    /*
      Lecturas en los cuatro estados, con `inicio` y `fin` SEPARADOS donde
      corresponde.

      Si `inicio == fin` el muro suprime el «empezó a leer», a propósito: es la
      firma de un libro que se registró ya terminado y no de uno que se leyó. Acá
      hay de los dos, para poder ver la diferencia.
    */
    const [term, term2, leyendo, pend, aband] = mios.slice(10, 15);

    await db.insert(lectura).values([
      // Leído de verdad: empezó en una fecha y terminó en otra. Dos eventos.
      { usuarioId: cuenta.id, edicionId: term!.edicionId, estado: 'terminado',
        progresoPct: 100,
        creada: dia(8), inicio: dia(8), fin: dia(18),
        actualizada: dia(18) },
      // Registrado ya leído: `inicio` y `fin` iguales. UN evento, «terminó».
      { usuarioId: cuenta.id, edicionId: term2!.edicionId, estado: 'terminado',
        progresoPct: 100,
        creada: dia(22), inicio: dia(22), fin: dia(22),
        actualizada: dia(22) },
      { usuarioId: cuenta.id, edicionId: leyendo!.edicionId, estado: 'leyendo',
        progresoPct: 20 + Math.floor(rnd() * 60),
        creada: dia(26), inicio: dia(26), fin: null,
        actualizada: dia(26) },
      // Sin `inicio`: es el único caso que emite «lo puso en pendientes».
      { usuarioId: cuenta.id, edicionId: pend!.edicionId, estado: 'pendiente',
        creada: dia(30), inicio: null, fin: null,
        actualizada: dia(30) },
      { usuarioId: cuenta.id, edicionId: aband!.edicionId, estado: 'abandonado',
        progresoPct: 30,
        creada: dia(32), inicio: dia(32), fin: dia(34),
        actualizada: dia(34) }
    ]);
    console.log('    5 lecturas (terminada, registrada-ya-leída, leyendo, pendiente, abandonada)');

    // Notas: una familiar, que sale al muro, y una privada, que no sale nunca.
    const [lecturaLeyendo] = await db.select({ id: lectura.id }).from(lectura)
      .where(and(eq(lectura.usuarioId, cuenta.id), eq(lectura.edicionId, leyendo!.edicionId)))
      .limit(1);
    await db.insert(nota).values([
      { lecturaId: lecturaLeyendo!.id, texto: NOTAS_FAMILIA[i % NOTAS_FAMILIA.length]!,
        visibilidad: 'familia', creada: dia(27) },
      { lecturaId: lecturaLeyendo!.id, texto: NOTAS_PRIVADAS[i % NOTAS_PRIVADAS.length]!,
        visibilidad: 'privada', creada: dia(28) }
    ]);

    // Reseñas sobre lo que terminó: es lo que llena las estrellas de las fichas.
    await db.insert(resena).values([
      { usuarioId: cuenta.id, obraId: term!.obraId, ...RESENAS[i % RESENAS.length]!,
        creada: dia(19), actualizada: dia(19) },
      { usuarioId: cuenta.id, obraId: term2!.obraId, ...RESENAS[(i + 3) % RESENAS.length]!,
        creada: dia(23), actualizada: dia(23) }
    ]);

    // Una lista familiar con ítems, y una privada que NO debe aparecer en ningún
    // muro — ni en el de esta persona.
    const [publica] = await db.insert(lista).values({
      propietarioId: cuenta.id, nombre: LISTAS_FAMILIA[i % LISTAS_FAMILIA.length]!,
      visibilidad: 'familia', colaborativa: i % 2 === 0,
      creada: dia(15)
    }).returning({ id: lista.id });

    await db.insert(listaItem).values(mios.slice(15, 19).map((l, n) => ({
      listaId: publica!.id, obraId: l.obraId, agregadoPor: cuenta.id, orden: n,
      agregado: dia(16 + n)
    })));

    const [privada] = await db.insert(lista).values({
      propietarioId: cuenta.id, nombre: LISTAS_PRIVADAS[i % LISTAS_PRIVADAS.length]!,
      visibilidad: 'privada', creada: dia(20)
    }).returning({ id: lista.id });
    await db.insert(listaItem).values({
      listaId: privada!.id, obraId: mios[19]!.obraId, agregadoPor: cuenta.id,
      agregado: dia(21)
    });
    console.log('    2 listas (una familiar con 4 ítems, una privada que no debe verse)');

    /*
      Préstamos: uno a una CUENTA, ya devuelto, y otro a TEXTO LIBRE y abierto.

      Los dos, porque `prestamo_destinatario_ck` admite las dos formas y el muro
      las dibuja distinto —una enlaza a un perfil y la otra no—. Con solo la
      primera, el camino del texto libre no se ve nunca.
    */
    const aQuien = cuentas[(i + 1) % cuentas.length]!;
    if (idsSueltos[0]) {
      await db.insert(prestamo).values({
        ejemplarId: idsSueltos[0], aUsuarioId: aQuien.id,
        desde: dia(12), hasta: dia(24),
        nota: 'Se lo llevó el fin de semana largo.'
      });
    }
    if (idsSueltos[1]) {
      await db.insert(prestamo).values({
        ejemplarId: idsSueltos[1], aTexto: ['la vecina del 4º', 'un compañero de la oficina',
          'mi hermana', 'Pablo, del kiosco', 'una amiga de la facultad', 'Mario, profe de literatura'][i]!,
        desde: dia(31)
      });
      await db.update(ejemplar).set({ estado: 'prestado' })
        .where(eq(ejemplar.id, idsSueltos[1]));
    }
    console.log('    2 préstamos (uno a una cuenta y devuelto, uno a texto libre y abierto)');
  }

  /*
    Recomendaciones DIRIGIDAS, cruzadas entre todas las cuentas.

    Van al final y no dentro del bucle porque necesitan que existan las seis: una
    recomendación tiene destinatario, y `recomendacion_no_a_si_mismo_ck` prohíbe
    mandársela a uno mismo.

    Unas cuantas quedan SIN VER —`vistaEn` en null—, que es lo que las hace
    aparecer en el inicio de quien las recibe. Las vistas siguen contando en el
    muro: el inicio dice qué falta atender y el muro dice qué pasó.
  */
  console.log('\n  recomendaciones cruzadas:');
  let n = 0;
  for (const [i, de] of cuentas.entries()) {
    for (const salto of [1, 3]) {
      const a = cuentas[(i + salto) % cuentas.length]!;
      if (a.id === de.id) continue;
      const libro = paraRecomendar[n]!;
      const vista = n % 3 === 0;
      await db.insert(recomendacion).values({
        obraId: libro.obraId, deUsuarioId: de.id, aUsuarioId: a.id,
        mensaje: MOTIVOS[n % MOTIVOS.length]!,
        // En los últimos diez días, y a dos por día: son el evento más
        // social que hay y conviene que asomen al inicio, que muestra cinco.
        creado: haceDias(10 - Math.floor(n / 2), 21, 15 + (n % 2) * 20),
        // Verla es un acto POSTERIOR a recibirla. Con la fecha al revés, el
        // dato es incoherente aunque ninguna consulta lo mire.
        vistaEn: vista ? haceDias(9 - Math.floor(n / 2), 9, 0) : null
      });
      console.log(`    ${de.nombre} → ${a.nombre}: «${libro.titulo}»${vista ? ' (vista)' : ''}`);
      n++;
    }
  }

  console.log(`\nListo. ${cuentas.length} cuentas, contraseña «${PASSWORD}» para todas.`);
  console.log('Entrá con cualquiera y mirá el final del inicio, o abrá /perfil/<id>.');
}

/**
 * Deshace exactamente lo que sembró `sembrar`, y nada más.
 *
 * El orden importa y no es el obvio. Borrar la cuenta arrastra en cascada sus
 * lecturas, notas, reseñas, listas y recomendaciones, pero hay TRES claves que
 * apuntan a `usuario` SIN cascada, y cada una frena el borrado:
 *
 *   - `ejemplar.propietario_id`, a propósito: un ejemplar guarda trabajo humano
 *     —su sitio, su nota— que nadie puede reponer. Y `prestamo.ejemplar_id` es
 *     `restrict`, así que los préstamos van todavía antes.
 *   - `lista_item.agregado_por`, también a propósito: un ítem lleva el
 *     comentario de quien lo puso y puede vivir en la lista de OTRA persona.
 *     Este es el que hizo fallar la primera versión de esta función.
 *   - `prestamo.a_usuario_id`, que se suelta a texto más abajo.
 *
 * Las localizaciones que creó («Rosario», «Madrid») se dejan: puede haberlas
 * usado otra cosa, y una localización vacía no molesta a nadie.
 */
async function limpiar() {
  const emails = PERSONAS.map((p) => p.email);
  const cuentas = await db.select({ id: usuario.id, nombre: usuario.nombre })
    .from(usuario).where(inArray(usuario.email, emails));

  if (cuentas.length === 0) {
    console.log('No hay nada sembrado que limpiar.');
    return;
  }

  const ids = cuentas.map((c) => c.id);
  const ejemplares = await db.select({ id: ejemplar.id }).from(ejemplar)
    .where(inArray(ejemplar.propietarioId, ids));
  const idsEjemplares = ejemplares.map((e) => e.id);

  if (idsEjemplares.length > 0) {
    await db.delete(prestamo).where(inArray(prestamo.ejemplarId, idsEjemplares));
    await db.delete(ejemplar).where(inArray(ejemplar.id, idsEjemplares));
  }

  // Los ítems que estas cuentas pusieron, estén en la lista de quien estén: la
  // cascada de `lista` solo alcanza a los de SUS listas, y uno puesto en la
  // lista colaborativa de otra persona frenaría el borrado.
  const items = await db.delete(listaItem)
    .where(inArray(listaItem.agregadoPor, ids)).returning({ listaId: listaItem.listaId });

  // Préstamos donde una cuenta sembrada era la DESTINATARIA de un ejemplar
  // ajeno: la fila no es nuestra, pero apunta a una cuenta que va a dejar de
  // existir. `prestamo.a_usuario_id` no tiene cascada, así que se sueltan a
  // texto para no perder el hecho de que ese libro estuvo prestado.
  for (const c of cuentas) {
    await db.update(prestamo)
      .set({ aUsuarioId: null, aTexto: c.nombre })
      .where(eq(prestamo.aUsuarioId, c.id));
  }

  await db.delete(usuario).where(inArray(usuario.id, ids));
  console.log(
    `Borradas ${cuentas.length} cuentas, ${idsEjemplares.length} ejemplares ` +
    `y ${items.length} ítems de lista.`
  );
}

const orden = process.argv[2] ?? 'sembrar';
try {
  if (orden === 'limpiar') await limpiar();
  else if (orden === 'sembrar') await sembrar();
  else {
    console.error(`Órdenes: sembrar (por defecto), limpiar. Recibí «${orden}».`);
    process.exitCode = 1;
  }
} finally {
  await cliente.end();
}
