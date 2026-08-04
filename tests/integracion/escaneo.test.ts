import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion, ejemplar, localizacion, trabajoEnriquecimiento, sitio, usuario } from '../../src/lib/server/db/schema';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '../../src/lib/server/ejemplares/escaneo';
import { registrarEscaneo } from '../../src/lib/server/enriquecimiento/ingesta';
import {
  procesarTrabajosEnriquecimiento, pendientesDeEnriquecer, vaciarColaEnriquecimiento,
  enriquecerEdicion
} from '../../src/lib/server/enriquecimiento/trabajos';
import { altaLibro } from '../../src/lib/server/catalogo/alta';
import type { ResultadoEnriquecimiento } from '../../src/lib/server/enriquecimiento/tipos';
import { dondeEstaElIsbn } from '../../src/lib/server/ejemplares/paradero';
import { editarEdicion } from '../../src/lib/server/catalogo/editar';
import { prestar } from '../../src/lib/server/ejemplares/prestamos';
import type { Usuario } from '../../src/lib/server/auth/session';
import { limpiarTablas } from '../ayudas/db';

async function crearPropietario() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [persona] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'fede@ejemplo.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  return persona;
}

const dune: ResultadoEnriquecimiento = {
  libro: {
    titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'eng', isbn: '9780441172719',
    editorial: 'Ace', anio: 1990, paginas: 412, sinopsis: 'Arrakis.', fuente: 'open-library'
  },
  portadaUrl: null
};

describe('registrarEscaneo', () => {
  beforeEach(limpiarTablas);

  it('crea un ejemplar físico desde la ficha normalizada del proveedor', async () => {
    const propietarioId = (await crearPropietario()).id;
    const resultado = await registrarEscaneo({
      isbn: '9780441172719', propietarioId, buscar: async () => dune
    });

    expect(resultado).toMatchObject({ estado: 'guardado', enriquecido: true });
    const [guardada] = await db.select().from(edicion).where(eq(edicion.id, resultado.edicionId!));
    const [copia] = await db.select().from(ejemplar).where(eq(ejemplar.edicionId, guardada.id));
    expect(guardada).toMatchObject({ titulo: 'Dune', isbn13: '9780441172719', fuenteMetadatos: 'open-library' });
    expect(copia).toMatchObject({ tipo: 'fisico', propietarioId, sitioId: null });
    expect(await db.select().from(trabajoEnriquecimiento)).toHaveLength(0);
  });

  it('da de alta una ficha de Goodreads con su portada y sin su descripción', async () => {
    const propietarioId = (await crearPropietario()).id;
    const portada =
      'https://m.media-amazon.com/images/S/compressed.photo.goodreads.com/books/1311585513i/12134916.jpg';
    const desdeGoodreads: ResultadoEnriquecimiento = {
      libro: {
        titulo: 'El libro del día del juicio final',
        // El ISBN de la ficha es OTRO, distinto del escaneado: el adaptador de
        // Goodreads en la práctica devuelve el mismo que se buscó, pero eso es una
        // garantía del adaptador, no de `ingesta.ts`. `registrarEscaneo` recibe
        // `buscar` inyectado, y la misma función también la llama la cola de
        // `trabajos.ts` con fuentes que no necesariamente coinciden — así que la
        // precedencia hay que probarla aquí, donde vive la regla, no confiando en
        // que el proveedor real nunca la contradiga.
        autores: ['Connie Willis'], idioma: 'spa', isbn: '9780441172719',
        editorial: null, anio: null, paginas: null, sinopsis: null, fuente: 'goodreads'
      },
      portadaUrl: portada
    };

    let pedida: string | null = null;
    const resultado = await registrarEscaneo({
      isbn: '978-84-666-2341-4', propietarioId,
      buscar: async () => desdeGoodreads,
      guardarPortada: async (url) => { pedida = url; return 'a'.repeat(64) + '.webp'; }
    });

    expect(resultado).toMatchObject({ estado: 'guardado', enriquecido: true });
    const [guardada] = await db.select().from(edicion).where(eq(edicion.id, resultado.edicionId!));

    expect(guardada).toMatchObject({
      titulo: 'El libro del día del juicio final',
      // El ISBN LEÍDO manda sobre el que trae la ficha (9780441172719 arriba), y
      // encima se normaliza: entró con guiones y se guarda sin ellos.
      isbn13: '9788466623414',
      fuenteMetadatos: 'goodreads',
      autoresTexto: 'Connie Willis',
      portadaExternaRuta: 'a'.repeat(64) + '.webp'
    });
    // La descripción de Goodreads se queda en su bloque atribuido de la ficha.
    expect(guardada.sinopsis).toBeNull();
    expect(pedida).toBe(portada);
    // Hubo ficha: no se encola nada.
    expect(await db.select().from(trabajoEnriquecimiento)).toHaveLength(0);
  });

  it('completa el ISBN de una edición existente que todavía no lo tenía', async () => {
    const propietarioId = (await crearPropietario()).id;
    const inicial = await altaLibro({ ...dune.libro, isbn: null, fuente: 'calibre' }, { tipo: 'nuevo' });
    if (!inicial) throw new Error('La edición inicial debería crearse.');

    await registrarEscaneo({ isbn: '9780441172719', propietarioId, buscar: async () => dune });

    const [actual] = await db.select().from(edicion).where(eq(edicion.id, inicial.edicionId));
    expect(actual.isbn13).toBe('9780441172719');
  });

  it('guarda una edición mínima y un único trabajo pendiente si ningún proveedor responde', async () => {
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn: '9788499180304', propietarioId, buscar: async () => null });
    await registrarEscaneo({ isbn: '9788499180304', propietarioId, buscar: async () => null });

    const ediciones = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    const trabajos = await db.select().from(trabajoEnriquecimiento)
      .where(eq(trabajoEnriquecimiento.isbn13, '9788499180304'));
    const copias = await db.select().from(ejemplar).where(eq(ejemplar.edicionId, ediciones[0].id));

    expect(ediciones).toHaveLength(1);
    expect(ediciones[0]).toMatchObject({ titulo: 'ISBN 9788499180304', fuenteMetadatos: 'scan-sin-metadata' });
    expect(trabajos).toHaveLength(1);
    expect(trabajos[0]).toMatchObject({ estado: 'pendiente', intentos: 0 });
    expect(copias).toHaveLength(2);
  });

  it('guarda la portada descargada fuera de la ruta de Calibre', async () => {
    const propietarioId = (await crearPropietario()).id;
    const resultado = await registrarEscaneo({
      isbn: '9780441172719', propietarioId,
      buscar: async () => ({ ...dune, portadaUrl: 'https://covers.openlibrary.org/b/id/999-L.jpg' }),
      guardarPortada: async () => 'b'.repeat(64) + '.webp'
    });

    const [guardada] = await db.select().from(edicion).where(eq(edicion.id, resultado.edicionId!));
    expect(guardada.portadaRuta).toBeNull();
    expect(guardada.portadaExternaRuta).toBe('b'.repeat(64) + '.webp');
  });

  it('completa una ficha mínima pendiente cuando el proveedor responde más tarde', async () => {
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn: '9788499180304', propietarioId, buscar: async () => null });
    const ficha = {
      libro: {
        titulo: 'El libro del cementerio', autores: ['Neil Gaiman'], idioma: 'spa', isbn: '9788499180304',
        editorial: 'Roca', anio: 2010, paginas: 288, sinopsis: null, fuente: 'open-library'
      },
      portadaUrl: null
    } satisfies ResultadoEnriquecimiento;

    const resultado = await procesarTrabajosEnriquecimiento({ buscar: async () => ficha });
    const [guardada] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    const [trabajo] = await db.select().from(trabajoEnriquecimiento).where(eq(trabajoEnriquecimiento.isbn13, '9788499180304'));

    expect(resultado).toMatchObject({ completados: 1, reintentados: 0 });
    expect(guardada).toMatchObject({ titulo: 'El libro del cementerio', fuenteMetadatos: 'open-library' });
    expect(trabajo.estado).toBe('completado');
  });

  it('ubica, anota y borra el ejemplar físico recién escaneado', async () => {
    const persona = await crearPropietario();
    const [estante] = await db.insert(sitio).values({ localizacionId: persona.localizacionId, nombre: 'Living', orden: 0 }).returning();
    const resultado = await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id, sitioId: estante.id, buscar: async () => dune
    });

    expect(resultado).toMatchObject({ estado: 'guardado', ejemplarId: expect.any(Number) });
    if (resultado.estado !== 'guardado') throw new Error('El ISBN de prueba no debería requerir revisión.');
    await actualizarEjemplarEscaneado(persona, resultado.ejemplarId!, estante.id, 'Segunda copia');
    const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, resultado.ejemplarId!));
    expect(actual).toMatchObject({ sitioId: estante.id, notaEjemplar: 'Segunda copia' });

    await borrarEjemplarEscaneado(persona, resultado.ejemplarId!);
    expect(await db.select().from(ejemplar).where(eq(ejemplar.id, resultado.ejemplarId!))).toHaveLength(0);
  });
});

describe('las tres puertas del enriquecimiento', () => {
  beforeEach(limpiarTablas);

  /**
   * El worker estaba escrito y NADA lo corría en producción: ni cron ni servicio.
   * La cola tenía quien la llenara —un ISBN que ningún proveedor conoce— y nadie que
   * la vaciara. Ahora hay tres puertas, y lo que estas pruebas fijan es que las tres
   * llamen al mismo camino: si una se desviara, un libro quedaría enriquecido de una
   * manera desde la ficha y de otra desde el cron.
   */
  const fichaDe = (isbn: string, titulo: string): ResultadoEnriquecimiento => ({
    libro: {
      titulo, autores: ['Alguien'], idioma: 'spa', isbn,
      editorial: 'Editorial', anio: 2020, paginas: 100, sinopsis: null, fuente: 'open-library'
    },
    portadaUrl: null
  });

  async function escanearSinDatos(isbn: string) {
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn, propietarioId, buscar: async () => null });
    return propietarioId;
  }

  it('pendientesDeEnriquecer es el «hay algo sucio» del cron', async () => {
    expect(await pendientesDeEnriquecer()).toBe(0);
    await escanearSinDatos('9788499180304');
    expect(await pendientesDeEnriquecer()).toBe(1);
  });

  /**
   * La cola se lee con UN SOLO reloj: el de la base.
   *
   * `proximo_intento` lo escribe Postgres —columna `timestamptz` con
   * `default now()`— y durante un tiempo se leía comparándolo contra un `Date`
   * de JavaScript. Son dos relojes, y en esta instalación dos MÁQUINAS: Postgres
   * corre dentro de la VM de Docker Desktop, que lleva su propia hora y se
   * separa de la del host hasta que alguien la corrige de un salto.
   *
   * Mientras la VM va adelantada, todo trabajo recién encolado queda invisible:
   * su `proximo_intento` es mayor que el «ahora» del host y la cola contesta que
   * no hay nada pendiente aunque la fila esté ahí. Se manifestaba como una suite
   * que fallaba una vez cada muchas corridas, siempre en las mismas cinco
   * pruebas —las cinco que leen la cola filtrando por tiempo— y siempre juntas.
   *
   * Acá el desvío se provoca a propósito, atrasando el reloj de Node: es la
   * misma situación que una VM adelantada, y es determinista. Con la
   * comparación hecha contra `now()` no cambia nada, que es justamente lo que
   * se quiere fijar.
   */
  it('la cola no depende de la hora que crea que es el proceso', async () => {
    await db.insert(trabajoEnriquecimiento).values({ isbn13: '9788499180304' });

    vi.setSystemTime(new Date(Date.now() - 60_000));
    try {
      expect(await pendientesDeEnriquecer()).toBe(1);
      expect((await procesarTrabajosEnriquecimiento({ buscar: async () => null })).reintentados).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * El presupuesto de la TANDA, que es el hermano del de la cascada.
   *
   * `buscar.ts` acota UN ISBN a 25 s porque el POST de /escanear vive detrás de
   * un proxy que corta a los 60. La acción «Buscar los datos» del administrador
   * hace diez de esos dentro de una petición igual de síncrona, o sea que
   * multiplicaba por diez el mismo techo contra el mismo corte: el
   * administrador recibía un 504 por trabajo que del lado del servidor había
   * salido bien. Lo que no entra en la tanda no se pierde, queda pendiente.
   */
  it('la tanda para cuando se le acaba el presupuesto y deja el resto pendiente', async () => {
    const propietarioId = (await crearPropietario()).id;
    for (const isbn of ['9788499180304', '9780441172719', '9788478884452']) {
      await registrarEscaneo({ isbn, propietarioId, buscar: async () => null });
    }

    // El reloj avanza 30 s por consulta: con 40 s de presupuesto entra el
    // primero (siempre) y el segundo, y el tercero ya no.
    let reloj = 0;
    const r = await procesarTrabajosEnriquecimiento({
      limite: 10,
      presupuestoMs: 40_000,
      ahora: () => reloj,
      buscar: async (isbn: string) => { reloj += 30_000; return fichaDe(isbn, `Título de ${isbn}`); }
    });

    expect(r.completados).toBe(2);
    expect(await pendientesDeEnriquecer()).toBe(1);
  });

  it('sin presupuesto procesa la tanda entera, que es lo que hace el cron', async () => {
    const propietarioId = (await crearPropietario()).id;
    for (const isbn of ['9788499180304', '9780441172719', '9788478884452']) {
      await registrarEscaneo({ isbn, propietarioId, buscar: async () => null });
    }

    let reloj = 0;
    const r = await procesarTrabajosEnriquecimiento({
      limite: 10,
      ahora: () => reloj,
      buscar: async (isbn: string) => { reloj += 600_000; return fichaDe(isbn, `Título de ${isbn}`); }
    });

    expect(r.completados).toBe(3);
    expect(await pendientesDeEnriquecer()).toBe(0);
  });

  it('vaciar la cola la vacía DE VERDAD, no de a 25', async () => {
    // Era el defecto: `procesarTrabajosEnriquecimiento` hace 25 y para, así que una
    // sesión de escaneo de trescientos tardaba doce noches en resolverse. Con un
    // límite de 2 por tanda, tres trabajos necesitan dos tandas.
    const propietarioId = (await crearPropietario()).id;
    // Los tres con dígito de control válido: `registrarEscaneo` rechaza un ISBN mal
    // formado antes de encolar nada, así que uno inventado hace fallar la prueba por
    // el motivo equivocado.
    const isbns = ['9788499180304', '9780441172719', '9788478884452'];
    for (const isbn of isbns) {
      await registrarEscaneo({ isbn, propietarioId, buscar: async () => null });
    }
    expect(await pendientesDeEnriquecer()).toBe(3);

    const r = await vaciarColaEnriquecimiento({
      porTanda: 2,
      pausaMs: 0,
      buscar: async (isbn: string) => fichaDe(isbn, `Título de ${isbn}`)
    });

    expect(r.completados).toBe(3);
    expect(r.tandas).toBe(2);
    expect(r.quedaronPendientes).toBe(0);
    expect(await pendientesDeEnriquecer()).toBe(0);
  });

  it('con la cola vacía no hace ni una tanda', async () => {
    // Es lo que permite que el cron corra todas las noches sin condición en el
    // crontab: una consulta y vuelve.
    let consultas = 0;
    const r = await vaciarColaEnriquecimiento({
      pausaMs: 0,
      buscar: async (isbn: string) => { consultas++; return fichaDe(isbn, 'No debería'); }
    });

    expect(r.tandas).toBe(0);
    expect(consultas).toBe(0);
  });

  it('corta si una tanda no completa nada, en vez de girar toda la noche', async () => {
    // Un proveedor caído reencola todo para más tarde. Insistir esta noche no va a
    // cambiar nada, así que se corta y se dice cuántos quedaron.
    await escanearSinDatos('9788499180304');
    const r = await vaciarColaEnriquecimiento({ pausaMs: 0, buscar: async () => null });

    expect(r.completados).toBe(0);
    expect(r.tandas).toBe(1);
    // Reencolado a futuro: ya no está «vencido», así que no queda pendiente AHORA.
    expect(r.quedaronPendientes).toBe(0);
    const [trabajo] = await db.select().from(trabajoEnriquecimiento);
    expect(trabajo.estado).toBe('pendiente');
    expect(trabajo.intentos).toBe(1);
  });

  it('desde la ficha se enriquece UNA edición, con el mismo resultado que el cron', async () => {
    await escanearSinDatos('9788499180304');
    const [antes] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    expect(antes.fuenteMetadatos).toBe('scan-sin-metadata');

    const r = await enriquecerEdicion(antes.id, {
      buscar: async (isbn: string) => fichaDe(isbn, 'El libro del cementerio')
    });

    expect(r.estado).toBe('enriquecida');
    const [despues] = await db.select().from(edicion).where(eq(edicion.id, antes.id));
    expect(despues).toMatchObject({
      titulo: 'El libro del cementerio', fuenteMetadatos: 'open-library'
    });
    const [trabajo] = await db.select().from(trabajoEnriquecimiento);
    expect(trabajo.estado).toBe('completado');
  });

  it('desde la ficha se puede insistir aunque el trabajo esté esperando su turno', async () => {
    // Un trabajo reintentado queda con `proximo_intento` a horas. Quien aprieta el
    // botón está pidiendo AHORA, así que el trabajo se reabre en vez de ignorarse.
    await escanearSinDatos('9788499180304');
    await vaciarColaEnriquecimiento({ pausaMs: 0, buscar: async () => null });

    const [trabajo] = await db.select().from(trabajoEnriquecimiento);
    expect(trabajo.proximoIntento.getTime()).toBeGreaterThan(Date.now());
    expect(await pendientesDeEnriquecer()).toBe(0);

    const [ed] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    const r = await enriquecerEdicion(ed.id, {
      buscar: async (isbn: string) => fichaDe(isbn, 'Ahora sí')
    });
    expect(r.estado).toBe('enriquecida');
  });

  it('una ficha que ya tiene datos no se toca', async () => {
    // La guarda es del worker y vale para las tres puertas: enriquecer una edición
    // completa pisaría datos buenos con los de un proveedor.
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn: '9780441172719', propietarioId, buscar: async () => dune });
    const [completa] = await db.select().from(edicion).where(eq(edicion.isbn13, '9780441172719'));

    const r = await enriquecerEdicion(completa.id, {
      buscar: async (isbn: string) => fichaDe(isbn, 'No debería pisar')
    });
    expect(r).toMatchObject({ estado: 'no-aplica' });

    const [sinTocar] = await db.select().from(edicion).where(eq(edicion.id, completa.id));
    expect(sinTocar.titulo).toBe('Dune');
  });

  it('sin datos del proveedor, la ficha lo dice y no revienta', async () => {
    await escanearSinDatos('9788499180304');
    const [ed] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    expect(await enriquecerEdicion(ed.id, { buscar: async () => null }))
      .toMatchObject({ estado: 'sin-datos' });
  });

  it('una edición que no existe no revienta', async () => {
    expect(await enriquecerEdicion(999_999)).toMatchObject({ estado: 'no-aplica' });
  });
});

describe('escanear un libro que ya está en el catálogo', () => {
  beforeEach(limpiarTablas);

  it('dice dónde está cada copia: en su sitio, o prestada', async () => {
    // «Prestado» es una localización como cualquier otra: el libro está fuera de
    // casa, con una persona, y eso es lo que hace falta saber cuando no aparece en
    // su estante.
    const persona = await crearPropietario();
    const [estante] = await db.insert(sitio)
      .values({ localizacionId: persona.localizacionId, nombre: 'Living', orden: 0 }).returning();

    await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id, sitioId: estante.id, buscar: async () => dune
    });

    const enCasa = await dondeEstaElIsbn('9780441172719');
    expect(enCasa).toMatchObject({ titulo: 'Dune', esFichaMinima: false });
    expect(enCasa!.copias).toHaveLength(1);
    expect(enCasa!.copias[0]).toMatchObject({ tipo: 'fisico', sitio: 'Living', prestadoA: null });

    // Se presta: la respuesta a «dónde está» cambia de estante a persona.
    await prestar(persona as Usuario, enCasa!.copias[0].ejemplarId, { texto: 'Cacho' });
    const prestado = await dondeEstaElIsbn('9780441172719');
    expect(prestado!.copias[0]).toMatchObject({ sitio: 'Living', prestadoA: 'Cacho' });
    expect(prestado!.copias[0].desde).toBeInstanceOf(Date);
  });

  it('un ISBN que no está devuelve null, sin inventar nada', async () => {
    expect(await dondeEstaElIsbn('9788499180304')).toBeNull();
  });

  it('marca la ficha mínima, que es la que se puede nombrar', async () => {
    const persona = await crearPropietario();
    await registrarEscaneo({ isbn: '9788499180304', propietarioId: persona.id, buscar: async () => null });

    const p = await dondeEstaElIsbn('9788499180304');
    expect(p).toMatchObject({ esFichaMinima: true, titulo: 'ISBN 9788499180304' });
    // Un ejemplar físico sin sitio no es un dato que falte: así entran los lotes.
    expect(p!.copias[0]).toMatchObject({ sitio: null, prestadoA: null });
  });

  it('una segunda copia de un libro que ya está NO va a revisión', async () => {
    // El defecto: `resolver` identifica por ISBN y compara el título normalizado. Con
    // el proveedor callado, `entradaMinima` llamaba al libro «ISBN 978…» mientras en el
    // catálogo se llamaba «Dune», así que devolvía `revisar` —«ISBN ya existe con otro
    // título»— y la segunda copia no se agregaba: iba a la cola.
    const persona = await crearPropietario();
    const primera = await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id, buscar: async () => dune
    });
    expect(primera.estado).toBe('guardado');

    // Mismo ISBN, sin datos del proveedor esta vez.
    const segunda = await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id, buscar: async () => null
    });

    expect(segunda.estado).toBe('guardado');
    const p = await dondeEstaElIsbn('9780441172719');
    expect(p!.copias).toHaveLength(2);
    // Y sigue llamándose Dune: la segunda no le cambió el nombre.
    expect(p!.titulo).toBe('Dune');
  });

  it('un título provisional tampoco lo manda a revisión si el ISBN ya está', async () => {
    const persona = await crearPropietario();
    await registrarEscaneo({ isbn: '9780441172719', propietarioId: persona.id, buscar: async () => dune });

    const segunda = await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id,
      tituloProvisional: 'El de la arena', buscar: async () => null
    });

    expect(segunda.estado).toBe('guardado');
    expect((await dondeEstaElIsbn('9780441172719'))!.titulo).toBe('Dune');
  });
});

describe('nombrar un libro que se escaneó sin ficha', () => {
  beforeEach(limpiarTablas);

  it('el nombre provisional reemplaza al «ISBN 978…»', async () => {
    const persona = await crearPropietario();
    const r = await registrarEscaneo({
      isbn: '9788499180304', propietarioId: persona.id,
      tituloProvisional: '  El de la tapa azul  ', buscar: async () => null
    });

    expect(r).toMatchObject({ estado: 'guardado', titulo: 'El de la tapa azul' });
    const [ed] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    expect(ed.titulo).toBe('El de la tapa azul');
    // Sigue siendo mínima: el nombre es provisional hasta que un proveedor conteste.
    expect(ed.fuenteMetadatos).toBe('scan-sin-metadata');
  });

  it('sin nombre provisional, el título es el ISBN', async () => {
    const persona = await crearPropietario();
    const r = await registrarEscaneo({
      isbn: '9788499180304', propietarioId: persona.id, buscar: async () => null
    });
    expect(r).toMatchObject({ titulo: 'ISBN 9788499180304' });
  });

  it('el proveedor manda sobre el nombre provisional', async () => {
    const persona = await crearPropietario();
    const r = await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id,
      tituloProvisional: 'El de la arena', buscar: async () => dune
    });
    expect(r).toMatchObject({ titulo: 'Dune' });
  });
});

describe('el enriquecimiento no pisa lo que escribió una persona', () => {
  beforeEach(limpiarTablas);

  it('editar la ficha a mano la saca de la cola del enriquecimiento', async () => {
    // El defecto, silencioso y con pérdida de datos: `editarEdicion` no tocaba
    // `fuente_metadatos`, así que una edición corregida a mano seguía siendo
    // `scan-sin-metadata` y el cron de la noche le reemplazaba título, autores,
    // editorial, año y sinopsis por los del proveedor. Días después y sin avisar.
    const persona = await crearPropietario();
    const r = await registrarEscaneo({
      isbn: '9788499180304', propietarioId: persona.id, buscar: async () => null
    });
    if (r.estado !== 'guardado') throw new Error('debería haberse guardado');

    await editarEdicion(r.edicionId, {
      titulo: 'El libro del cementerio',
      autores: ['Neil Gaiman'],
      editorial: null, anio: null, paginas: null, isbn: '9788499180304', sinopsis: null
    });

    const [tras] = await db.select().from(edicion).where(eq(edicion.id, r.edicionId));
    expect(tras.fuenteMetadatos).toBe('manual');

    // Y ahora el enriquecimiento lo deja en paz: cierra el trabajo diciendo que ya no
    // es una ficha mínima, en vez de sobrescribir el título escrito a mano.
    const antes = tras.titulo;
    await vaciarColaEnriquecimiento({
      pausaMs: 0,
      buscar: async () => ({
        libro: {
          titulo: 'TÍTULO DEL PROVEEDOR', autores: ['Otro'], idioma: 'spa',
          isbn: '9788499180304', editorial: null, anio: null, paginas: null,
          sinopsis: null, fuente: 'open-library'
        },
        portadaUrl: null
      })
    });

    const [despues] = await db.select().from(edicion).where(eq(edicion.id, r.edicionId));
    expect(despues.titulo).toBe(antes);
    expect(despues.titulo).toBe('El libro del cementerio');
  });

  it('y «Buscar los datos» de la ficha dice que ya no aplica', async () => {
    const persona = await crearPropietario();
    const r = await registrarEscaneo({
      isbn: '9788499180304', propietarioId: persona.id, buscar: async () => null
    });
    if (r.estado !== 'guardado') throw new Error('debería haberse guardado');

    await editarEdicion(r.edicionId, {
      titulo: 'Nombrado a mano', autores: [], editorial: null, anio: null,
      paginas: null, isbn: '9788499180304', sinopsis: null
    });

    expect(await enriquecerEdicion(r.edicionId)).toMatchObject({ estado: 'no-aplica' });
  });
});
