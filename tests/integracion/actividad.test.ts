import { describe, it, expect, beforeEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import {
  localizacion, usuario, obra, edicion, resena, lectura, ejemplar, lista, listaItem, nota,
  prestamo, recomendacion
} from '../../src/lib/server/db/schema';
import { actividad } from '../../src/lib/server/actividad';
import { RAFAGA_MUESTRA } from '../../src/lib/server/actividad/ramas';
import { fijarFin, marcarEstado } from '../../src/lib/server/lecturas';
import { limpiarTablas } from '../ayudas/db';

/**
 * Dos personas y dos libros. Crece con las tareas siguientes; lo que se agregue
 * acá lo ve todo el fichero, así que va lo COMÚN y nada más.
 */
export async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa!.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa!.id
  }).returning();

  const [dune] = await db.insert(obra)
    .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [edDune] = await db.insert(edicion)
    .values({ obraId: dune!.id, titulo: 'Dune', tituloNorm: 'dune' }).returning();

  const [solaris] = await db.insert(obra)
    .values({ tituloCanonico: 'Solaris', tituloNorm: 'solaris' }).returning();
  const [edSolaris] = await db.insert(edicion)
    .values({ obraId: solaris!.id, titulo: 'Solaris', tituloNorm: 'solaris' }).returning();

  return {
    casa: casa!, fede: fede!, ana: ana!,
    dune: dune!, edDune: edDune!, solaris: solaris!, edSolaris: edSolaris!
  };
}

describe('actividad — reseñas', () => {
  beforeEach(limpiarTablas);

  it('una reseña es un evento, con su actor y su puntaje', async () => {
    const { fede, dune } = await contexto();
    await db.insert(resena).values({ usuarioId: fede.id, obraId: dune.id, puntaje: 4 });

    const { eventos } = await actividad({ limite: 5 });

    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({
      tipo: 'resena', actorId: fede.id, actorNombre: 'Fede',
      obraId: dune.id, titulo: 'Dune', extra: { puntaje: 4 }
    });
  });

  it('el muro trae a todas las cuentas, y `usuarioId` lo acota a una', async () => {
    const { fede, ana, dune, solaris } = await contexto();
    await db.insert(resena).values([
      { usuarioId: fede.id, obraId: dune.id, puntaje: 4 },
      { usuarioId: ana.id, obraId: solaris.id, puntaje: 5 }
    ]);

    // Sin filtro: la casa entera, y la propia cuenta incluida. `visibilidad =
    // 'familia'` ya significa hoy «cualquier cuenta con sesión» —ver
    // `listasVisibles`—, así que el muro no filtra por localización.
    expect((await actividad({ limite: 5 })).eventos).toHaveLength(2);
    expect((await actividad({ usuarioId: ana.id, limite: 5 })).eventos)
      .toMatchObject([{ actorId: ana.id, titulo: 'Solaris' }]);
  });

  it('ordena de lo más nuevo a lo más viejo y respeta el límite', async () => {
    const { fede, dune, solaris } = await contexto();
    await db.insert(resena).values([
      { usuarioId: fede.id, obraId: dune.id, puntaje: 4, creada: new Date('2026-01-01T00:00:00Z') },
      { usuarioId: fede.id, obraId: solaris.id, puntaje: 5, creada: new Date('2026-05-01T00:00:00Z') }
    ]);

    const { eventos } = await actividad({ limite: 1 });
    expect(eventos.map((e) => e.titulo)).toEqual(['Solaris']);
  });

  it('el cursor recorre el muro sin repetir ni saltear', async () => {
    const { fede, dune, solaris } = await contexto();
    await db.insert(resena).values([
      { usuarioId: fede.id, obraId: dune.id, puntaje: 4, creada: new Date('2026-01-01T00:00:00Z') },
      { usuarioId: fede.id, obraId: solaris.id, puntaje: 5, creada: new Date('2026-05-01T00:00:00Z') }
    ]);

    const p1 = await actividad({ limite: 1 });
    const p2 = await actividad({ limite: 1, cursor: p1.cursor });
    const p3 = await actividad({ limite: 1, cursor: p2.cursor });

    expect(p1.eventos.map((e) => e.titulo)).toEqual(['Solaris']);
    expect(p2.eventos.map((e) => e.titulo)).toEqual(['Dune']);
    expect(p3.eventos).toEqual([]);
    // Se acabó: sin más filas no hay cursor que ofrecer, y la pantalla usa eso
    // para esconder «Cargar más».
    expect(p3.cursor).toBeNull();
  });

  it('el cursor cruza fronteras de tipo sin repetir ni saltear', async () => {
    /*
      Las otras pruebas de cursor usan SOLO reseñas, así que el corte
      `(fecha, tipo, ref_id) < (…)` nunca compara dos tipos distintos — y ese es
      justo el camino que recorre `/perfil/[id]` con más de 30 eventos.

      Acá hay siete eventos de cinco tipos: se recorre el muro de a uno y se
      compara con pedirlo entero de una vez. Si el corte se equivocara con el
      `tipo`, la concatenación repetiría o perdería alguno.
    */
    const { fede, edDune, dune, edSolaris } = await contexto();
    await db.insert(resena).values({
      usuarioId: fede.id, obraId: dune.id, puntaje: 4, creada: new Date('2026-05-01T00:00:00Z')
    });
    await db.insert(lista).values({
      propietarioId: fede.id, nombre: 'Verano', visibilidad: 'familia',
      creada: new Date('2026-04-01T00:00:00Z')
    });
    await db.insert(lectura).values([
      { usuarioId: fede.id, edicionId: edDune.id, estado: 'terminado',
        inicio: new Date('2026-02-01T00:00:00Z'), fin: new Date('2026-03-01T00:00:00Z') },
      { usuarioId: fede.id, edicionId: edSolaris.id, estado: 'pendiente',
        creada: new Date('2026-01-15T00:00:00Z') }
    ]);
    await db.insert(ejemplar).values({
      edicionId: edDune.id, propietarioId: fede.id, tipo: 'fisico',
      creado: new Date('2026-01-01T00:00:00Z')
    });

    const entero = (await actividad({ limite: 50 })).eventos;
    expect(new Set(entero.map((e) => e.tipo)).size).toBeGreaterThan(3);

    const paginado: typeof entero = [];
    let cursor: string | null = null;
    for (let vuelta = 0; vuelta < 20; vuelta++) {
      const p: Awaited<ReturnType<typeof actividad>> = await actividad({ limite: 1, cursor });
      paginado.push(...p.eventos);
      cursor = p.cursor;
      if (cursor === null) break;
    }

    expect(paginado.map((e) => `${e.tipo}:${e.refId}`))
      .toEqual(entero.map((e) => `${e.tipo}:${e.refId}`));
  });

  it('pagina eventos que comparten marca de tiempo al microsegundo', async () => {
    /*
      El corte del cursor viaja como un `Date` de JavaScript, que llega al
      MILISEGUNDO, mientras Postgres guarda `timestamptz` con microsegundos. Sin
      truncar, la fecha del cursor quedaba por DEBAJO de la del evento real y la
      comparación de fila se comía todo lo que compartía ese milisegundo: la
      página siguiente volvía vacía, `cursor` venía null, «Cargar más»
      desaparecía y el resto del muro quedaba inalcanzable.

      Seis filas insertadas en UNA sentencia comparten `creada` exacta, con
      microsegundos no nulos: es lo que hace `now()` y es lo que dejó la
      migración `0032` en las filas viejas de `lista_item`. Las demás pruebas de
      cursor de este fichero no lo ven porque fijan la fecha a mano con los
      dígitos submilisegundo en cero.
    */
    const { fede } = await contexto();
    const obras = [];
    for (let i = 0; i < 6; i++) {
      const [o] = await db.insert(obra)
        .values({ tituloCanonico: `Libro ${i}`, tituloNorm: `libro ${i}` }).returning();
      obras.push(o!);
    }
    await db.insert(resena).values(
      obras.map((o, i) => ({ usuarioId: fede.id, obraId: o.id, puntaje: (i % 5) + 1 }))
    );

    const [{ distintas }] = await db.execute(sql`
      select count(distinct creada) as distintas from resena
    `) as unknown as [{ distintas: string }];
    expect(Number(distintas), 'las seis deben compartir marca de tiempo').toBe(1);

    const vistos: string[] = [];
    let cursor: string | null = null;
    for (let vuelta = 0; vuelta < 10; vuelta++) {
      const p: Awaited<ReturnType<typeof actividad>> = await actividad({ limite: 2, cursor });
      vistos.push(...p.eventos.map((e) => e.refId));
      cursor = p.cursor;
      if (cursor === null) break;
    }

    expect(vistos).toHaveLength(6);
    expect(new Set(vistos).size, 'sin repetidos').toBe(6);
  });

  it('un cursor con forma inválida sirve la primera página en vez de fallar', async () => {
    const { fede, dune } = await contexto();
    await db.insert(resena).values({ usuarioId: fede.id, obraId: dune.id, puntaje: 4 });

    const { eventos } = await actividad({ limite: 5, cursor: 'basura-pegada-en-la-url' });
    expect(eventos).toHaveLength(1);
  });
});

describe('actividad — lecturas', () => {
  beforeEach(limpiarTablas);

  it('una lectura pendiente y nunca empezada es «lo puso en pendientes»', async () => {
    const { fede, edDune, dune } = await contexto();
    await marcarEstado(fede.id, edDune.id, 'pendiente');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos).toMatchObject([
      { tipo: 'pendiente', actorId: fede.id, obraId: dune.id, titulo: 'Dune' }
    ]);
  });

  it('empezar a leer emite «empezó» y NO «puso en pendientes»', async () => {
    // `marcarEstado` inserta con `inicio: ahora` cuando el estado no es
    // 'pendiente' (línea 100), así que `creada` e `inicio` quedan a segundos.
    // Con el filtro ingenuo esto daría DOS eventos para un solo acto.
    const { fede, edDune } = await contexto();
    await marcarEstado(fede.id, edDune.id, 'leyendo');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo)).toEqual(['empezo']);
  });

  it('abandonar emite «abandonó» y NO «terminó», aunque `fin` esté puesto', async () => {
    // La trampa: la línea 87 es `fin: cierra ? (ultima.fin ?? ahora) : null` y
    // `CERRADOS` incluye 'abandonado'. Filtrar «terminó» solo por `fin is not
    // null` diría «Fede terminó Dune» de un libro que abandonó.
    const { fede, edDune } = await contexto();
    await marcarEstado(fede.id, edDune.id, 'abandonado');

    const [fila] = await db.select().from(lectura);
    expect(fila!.fin).not.toBeNull();

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo)).toEqual(['abandono']);
  });

  it('registrar un libro ya leído no dice que lo empezaste hoy', async () => {
    // El mismo problema que el de arriba, y el más común de los dos: marcar
    // «Terminado» un libro que leíste hace diez años escribe `inicio` y `fin`
    // con el MISMO `ahora`, así que el muro decía «empezó a leer» y «terminó» en
    // el mismo segundo. Solo el segundo es un hecho.
    const { fede, edDune } = await contexto();
    await marcarEstado(fede.id, edDune.id, 'terminado');

    const [fila] = await db.select().from(lectura);
    expect(fila!.inicio).not.toBeNull();
    expect(fila!.fin?.getTime()).toBe(fila!.inicio?.getTime());

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo)).toEqual(['termino']);
  });

  it('marcar «leyendo» y después «terminado» sí da los dos eventos', async () => {
    // La otra cara: dos llamadas son dos `ahora`, `fin > inicio`, y las dos
    // cosas pasaron de verdad. El filtro de `ramaEmpezo` no se las come.
    const { fede, edDune } = await contexto();
    await marcarEstado(fede.id, edDune.id, 'leyendo');
    await marcarEstado(fede.id, edDune.id, 'terminado');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo).sort()).toEqual(['empezo', 'termino']);
  });

  it('corregir la fecha de fin NO borra el «empezó a leer»', async () => {
    /*
      `fijarFin` asigna `inicio := fin` cuando la fecha nueva es anterior al
      inicio —«una lectura que empieza después de terminar es un dato
      incoherente»— y ese es el camino normal para cargar un libro leído hace
      años. El primer filtro de `ramaEmpezo` suprimía todo `inicio == fin`
      afirmando que solo podía salir de una misma llamada; era falso, y esto
      borraba en silencio un evento real y sin forma de recuperarlo.
    */
    const { fede, edDune } = await contexto();
    await marcarEstado(fede.id, edDune.id, 'leyendo');
    await marcarEstado(fede.id, edDune.id, 'terminado');
    expect((await actividad({ limite: 5 })).eventos.map((e) => e.tipo).sort())
      .toEqual(['empezo', 'termino']);

    await fijarFin(fede.id, edDune.id, new Date('2025-11-20T12:00:00'));

    const [fila] = await db.select().from(lectura);
    expect(fila!.inicio?.getTime(), 'fijarFin igualó las dos fechas')
      .toBe(fila!.fin?.getTime());

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo).sort()).toEqual(['empezo', 'termino']);
  });

  it('terminar un libro empezado da «empezó» y «terminó», en ese orden', async () => {
    const { fede, edDune } = await contexto();
    await db.insert(lectura).values({
      usuarioId: fede.id, edicionId: edDune.id, estado: 'terminado',
      inicio: new Date('2026-01-01T00:00:00Z'), fin: new Date('2026-02-01T00:00:00Z')
    });

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo)).toEqual(['termino', 'empezo']);
    expect(eventos[0]!.fecha.toISOString()).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('actividad — altas y bajas', () => {
  beforeEach(limpiarTablas);

  /*
    `creado` va SIEMPRE explícito en estas pruebas.

    `ejemplar.creado` es `defaultNow()` pero no generada, así que se puede
    escribir. Separar dos altas con un `sleep` mediría el reloj de la máquina y
    no la regla: sería una prueba que falla en una máquina cargada y pasa en la
    de al lado.
  */
  const alta = (propietarioId: number, edicionId: number, creado: string) =>
    db.insert(ejemplar).values({
      edicionId, propietarioId, tipo: 'fisico', creado: new Date(creado)
    }).returning();

  it('dos altas dentro del umbral son un solo evento', async () => {
    const { fede, edDune, edSolaris } = await contexto();
    await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');
    await alta(fede.id, edSolaris.id, '2026-03-01T10:05:00Z');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ tipo: 'alta', actorId: fede.id, extra: { cuantos: 2 } });
    // La fecha de la ráfaga es la de la PRIMERA alta de la isla.
    expect(eventos[0]!.fecha.toISOString()).toBe('2026-03-01T10:00:00.000Z');
  });

  it('dos altas separadas por más del umbral son dos eventos', async () => {
    const { fede, edDune, edSolaris } = await contexto();
    await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');
    await alta(fede.id, edSolaris.id, '2026-03-01T10:11:00Z');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos).toHaveLength(2);
  });

  it('dos personas no comparten ráfaga aunque carguen a la vez', async () => {
    const { fede, ana, edDune, edSolaris } = await contexto();
    await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');
    await alta(ana.id, edSolaris.id, '2026-03-01T10:01:00Z');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos).toHaveLength(2);
    expect(new Set(eventos.map((e) => e.actorId))).toEqual(new Set([fede.id, ana.id]));
  });

  it('una ráfaga de una sola alta lleva el título, para dibujarse como alta normal', async () => {
    const { fede, edDune, dune } = await contexto();
    await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos[0]).toMatchObject({
      tipo: 'alta', titulo: 'Dune', obraId: dune.id, extra: { cuantos: 1 }
    });
  });

  it('una ráfaga de varias no tiene título propio, pero trae la muestra', async () => {
    const { fede, edDune, edSolaris } = await contexto();
    await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');
    await alta(fede.id, edSolaris.id, '2026-03-01T10:01:00Z');

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos[0]!.titulo).toBeNull();
    expect(eventos[0]!.obraId).toBeNull();
    const muestra = eventos[0]!.extra.muestra as { titulo: string }[];
    expect(muestra.map((m) => m.titulo).sort()).toEqual(['Dune', 'Solaris']);
  });

  it('la muestra se corta en RAFAGA_MUESTRA aunque la ráfaga sea enorme', async () => {
    // Sin esta prueba, el corte `[1:12]` nunca se ejercita: las demás ráfagas de
    // este fichero son de dos libros. Y es lo que impide que el inicio mande
    // 1.846 títulos al HTML dentro de un `jsonb`.
    const { fede } = await contexto();
    for (let i = 0; i < RAFAGA_MUESTRA + 3; i++) {
      const [o] = await db.insert(obra)
        .values({ tituloCanonico: `Libro ${i}`, tituloNorm: `libro ${i}` }).returning();
      const [ed] = await db.insert(edicion)
        .values({ obraId: o!.id, titulo: `Libro ${i}`, tituloNorm: `libro ${i}` }).returning();
      await alta(fede.id, ed!.id, `2026-03-01T10:0${i % 6}:00Z`);
    }

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos[0]!.extra.cuantos).toBe(RAFAGA_MUESTRA + 3);
    expect(eventos[0]!.extra.muestra).toHaveLength(RAFAGA_MUESTRA);
  });

  it('dos ejemplares de la MISMA obra en una ráfaga llevan claves distintas', async () => {
    /*
      La muestra se agrega sobre filas de `ejemplar`, así que agregar el físico y
      el epub del mismo libro dentro de la misma ventana mete el mismo `obraId`
      dos veces. La plantilla la recorre con un `each` CLAVEADO: con la clave en
      `obraId`, Svelte lanza `each_key_duplicate` —también en producción— y se
      cae la página entera, no el renglón. Por eso cada elemento lleva el id del
      ejemplar.

      El sembrador no puede exponerlo: usa `distinct on (o.id)` y le da a cada
      persona una tajada disjunta, así que sus ráfagas nunca repiten obra.
    */
    const { fede, dune, edDune } = await contexto();
    const [otraEdicion] = await db.insert(edicion)
      .values({ obraId: dune.id, titulo: 'Dune (bolsillo)', tituloNorm: 'dune bolsillo' })
      .returning();

    await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');
    await alta(fede.id, otraEdicion!.id, '2026-03-01T10:02:00Z');

    const { eventos } = await actividad({ limite: 5 });
    const muestra = eventos[0]!.extra.muestra as { id: number; obraId: number }[];

    expect(eventos[0]!.extra.cuantos).toBe(2);
    expect(muestra.map((m) => m.obraId), 'la obra SÍ se repite, y está bien')
      .toEqual([dune.id, dune.id]);
    expect(new Set(muestra.map((m) => m.id)).size, 'la clave del each no puede repetirse')
      .toBe(2);
  });

  it('un ejemplar retirado emite una baja, además de su alta', async () => {
    const { fede, edDune } = await contexto();
    const [ej] = await alta(fede.id, edDune.id, '2026-03-01T10:00:00Z');
    await db.update(ejemplar)
      .set({ retiradoEn: new Date('2026-06-01T10:00:00Z'), sitioId: null })
      .where(eq(ejemplar.id, ej!.id));

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.map((e) => e.tipo)).toEqual(['baja', 'alta']);
  });
});

describe('actividad — listas y notas', () => {
  beforeEach(limpiarTablas);

  it('una lista familiar es un evento; una privada no aparece nunca', async () => {
    const { fede } = await contexto();
    await db.insert(lista).values([
      { propietarioId: fede.id, nombre: 'Para el verano', visibilidad: 'familia' },
      { propietarioId: fede.id, nombre: 'Regalos', visibilidad: 'privada' }
    ]);

    // Ni en el muro de la casa...
    const casa = await actividad({ limite: 5 });
    expect(casa.eventos).toMatchObject([{ tipo: 'lista', extra: { lista: 'Para el verano' } }]);

    // ...ni en la página de su PROPIO dueño. Un muro es para los demás.
    const propia = await actividad({ usuarioId: fede.id, limite: 5 });
    expect(propia.eventos).toHaveLength(1);
  });

  it('el actor de un ítem es quien lo agregó, no el dueño de la lista', async () => {
    const { fede, ana, dune } = await contexto();
    const [colaborativa] = await db.insert(lista).values({
      propietarioId: ana.id, nombre: 'Entre las dos',
      visibilidad: 'familia', colaborativa: true
    }).returning();
    await db.insert(listaItem).values({
      listaId: colaborativa!.id, obraId: dune.id, agregadoPor: fede.id
    });

    const { eventos } = await actividad({ limite: 5 });
    const item = eventos.find((e) => e.tipo === 'lista_item')!;
    expect(item.actorId).toBe(fede.id);
    expect(item.actorNombre).toBe('Fede');
    expect(item.extra).toMatchObject({ lista: 'Entre las dos', listaId: colaborativa!.id });
    // Clave compuesta: la referencia es 'listaId:obraId'.
    expect(item.refId).toBe(`${colaborativa!.id}:${dune.id}`);
  });

  it('los ítems de una lista privada tampoco salen', async () => {
    const { fede, dune } = await contexto();
    const [privada] = await db.insert(lista).values({
      propietarioId: fede.id, nombre: 'Regalos', visibilidad: 'privada'
    }).returning();
    await db.insert(listaItem).values({
      listaId: privada!.id, obraId: dune.id, agregadoPor: fede.id
    });

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.filter((e) => e.tipo === 'lista_item')).toEqual([]);
  });

  it('una nota familiar sale con el autor de SU LECTURA; la privada no sale', async () => {
    const { fede, edDune, dune } = await contexto();
    const [l] = await db.insert(lectura).values({
      usuarioId: fede.id, edicionId: edDune.id, estado: 'leyendo',
      inicio: new Date('2026-01-01T00:00:00Z')
    }).returning();
    await db.insert(nota).values([
      { lecturaId: l!.id, texto: 'Para comentar', visibilidad: 'familia' },
      { lecturaId: l!.id, texto: 'Para mí', visibilidad: 'privada' }
    ]);

    // Ojo con `notasVisibles`: esa función SÍ muestra tus notas privadas cuando
    // sos vos quien mira. El muro no.
    const { eventos } = await actividad({ usuarioId: fede.id, limite: 10 });
    const notas = eventos.filter((e) => e.tipo === 'nota');
    expect(notas).toHaveLength(1);
    expect(notas[0]).toMatchObject({ actorId: fede.id, obraId: dune.id, titulo: 'Dune' });
  });
});

describe('actividad — préstamos y recomendaciones', () => {
  beforeEach(limpiarTablas);

  it('el actor de un préstamo es el DUEÑO del ejemplar, no quien lo recibe', async () => {
    const { fede, ana, edDune, dune } = await contexto();
    const [ej] = await db.insert(ejemplar).values({
      edicionId: edDune.id, propietarioId: fede.id, tipo: 'fisico',
      creado: new Date('2026-01-01T00:00:00Z')
    }).returning();
    await db.insert(prestamo).values({
      ejemplarId: ej!.id, aUsuarioId: ana.id, desde: new Date('2026-03-01T00:00:00Z')
    });

    const { eventos } = await actividad({ limite: 10 });
    const p = eventos.find((e) => e.tipo === 'presto')!;
    expect(p.actorId).toBe(fede.id);
    expect(p.obraId).toBe(dune.id);
    expect(p.extra).toMatchObject({ aUsuarioId: ana.id, aNombre: 'Ana', aTexto: null });
  });

  it('un préstamo a texto libre no desaparece del muro', async () => {
    // `prestamo_destinatario_ck` solo exige UNO de los dos. Un join a secas
    // contra `usuario` borraría del muro los préstamos a gente de fuera de casa.
    const { fede, edDune } = await contexto();
    const [ej] = await db.insert(ejemplar).values({
      edicionId: edDune.id, propietarioId: fede.id, tipo: 'fisico',
      creado: new Date('2026-01-01T00:00:00Z')
    }).returning();
    await db.insert(prestamo).values({
      ejemplarId: ej!.id, aTexto: 'La vecina del 4º', desde: new Date('2026-03-01T00:00:00Z')
    });

    const { eventos } = await actividad({ limite: 10 });
    const p = eventos.find((e) => e.tipo === 'presto')!;
    expect(p.extra).toMatchObject({ aUsuarioId: null, aNombre: null, aTexto: 'La vecina del 4º' });
  });

  it('devolver emite un segundo evento, y un préstamo abierto no lo emite', async () => {
    const { fede, ana, edDune, edSolaris } = await contexto();
    const [uno] = await db.insert(ejemplar).values({
      edicionId: edDune.id, propietarioId: fede.id, tipo: 'fisico',
      creado: new Date('2026-01-01T00:00:00Z')
    }).returning();
    const [otro] = await db.insert(ejemplar).values({
      edicionId: edSolaris.id, propietarioId: fede.id, tipo: 'fisico',
      creado: new Date('2026-01-01T00:00:00Z')
    }).returning();
    await db.insert(prestamo).values([
      { ejemplarId: uno!.id, aUsuarioId: ana.id,
        desde: new Date('2026-03-01T00:00:00Z'), hasta: new Date('2026-04-01T00:00:00Z') },
      { ejemplarId: otro!.id, aUsuarioId: ana.id, desde: new Date('2026-03-01T00:00:00Z') }
    ]);

    const { eventos } = await actividad({ limite: 10 });
    expect(eventos.filter((e) => e.tipo === 'presto')).toHaveLength(2);
    expect(eventos.filter((e) => e.tipo === 'devolvio')).toHaveLength(1);
  });

  it('una recomendación cuenta el hecho y NUNCA el mensaje', async () => {
    const { fede, ana, dune } = await contexto();
    await db.insert(recomendacion).values({
      obraId: dune.id, deUsuarioId: fede.id, aUsuarioId: ana.id,
      mensaje: 'Leelo antes de que te lo cuenten.'
    });

    const { eventos } = await actividad({ limite: 5 });
    const r = eventos.find((e) => e.tipo === 'recomendo')!;
    expect(r.actorId).toBe(fede.id);
    expect(r.extra).toMatchObject({ aUsuarioId: ana.id, aNombre: 'Ana' });
    // El mensaje se escribió PARA UNA PERSONA. No sale en ningún campo.
    expect(JSON.stringify(r)).not.toContain('antes de que te lo cuenten');
  });

  it('marcarla como vista no la saca del muro', async () => {
    // En el inicio de quien la recibe, «visto» la hace desaparecer. El muro
    // cuenta lo que pasó, no lo que falta atender.
    const { fede, ana, dune } = await contexto();
    await db.insert(recomendacion).values({
      obraId: dune.id, deUsuarioId: fede.id, aUsuarioId: ana.id,
      mensaje: 'Insisto.', vistaEn: new Date('2026-04-01T00:00:00Z')
    });

    const { eventos } = await actividad({ limite: 5 });
    expect(eventos.filter((e) => e.tipo === 'recomendo')).toHaveLength(1);
  });
});
