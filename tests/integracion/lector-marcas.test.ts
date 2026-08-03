import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, lectura, marca } from '../../src/lib/server/db/schema';
import {
  crearMarca, marcasDe, editarNota, borrarMarca, MAX_EXTRACTO
} from '../../src/lib/server/lecturas/marcas';
import { marcarEstado, ultimaLectura } from '../../src/lib/server/lecturas';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  return { fede, ana, ed };
}

describe('marcas del lector', () => {
  beforeEach(limpiarTablas);

  it('guarda un marcapáginas y lo devuelve', async () => {
    const { fede, ed } = await contexto();
    await crearMarca(fede.id, ed.id, 'EPUB', {
      tipo: 'marcapagina', cfi: 'epubcfi(/6/4)', fraccion: 12
    });

    const marcas = await marcasDe(fede.id, ed.id, 'EPUB');
    expect(marcas).toHaveLength(1);
    expect(marcas[0]).toMatchObject({
      tipo: 'marcapagina', cfi: 'epubcfi(/6/4)', fraccion: 12, texto: null, extracto: null
    });
  });

  it('guarda un subrayado con su extracto y una nota con las dos cosas', async () => {
    const { fede, ed } = await contexto();
    await crearMarca(fede.id, ed.id, 'EPUB', {
      tipo: 'subrayado', cfi: 'a', fraccion: 5, extracto: 'el desierto es una plegaria'
    });
    await crearMarca(fede.id, ed.id, 'EPUB', {
      tipo: 'nota', cfi: 'b', fraccion: 9, extracto: 'la especia debe fluir', texto: 'ojo con esto'
    });

    const marcas = await marcasDe(fede.id, ed.id, 'EPUB');
    expect(marcas.map((m) => m.tipo)).toEqual(['subrayado', 'nota']);
    expect(marcas[0].extracto).toBe('el desierto es una plegaria');
    expect(marcas[1]).toMatchObject({ extracto: 'la especia debe fluir', texto: 'ojo con esto' });
  });

  // Se lee por dónde va el libro, no por cuándo se marcó.
  it('ordena por posición en el libro, no por fecha', async () => {
    const { fede, ed } = await contexto();
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'tarde', fraccion: 80 });
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'temprano', fraccion: 3 });

    expect((await marcasDe(fede.id, ed.id, 'EPUB')).map((m) => m.cfi))
      .toEqual(['temprano', 'tarde']);
  });

  it('marcar dos veces el mismo sitio no crea dos filas', async () => {
    const { fede, ed } = await contexto();
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 10 });
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 10 });

    expect(await marcasDe(fede.id, ed.id, 'EPUB')).toHaveLength(1);
  });

  it('la marca es por formato: el EPUB y el MOBI no se mezclan', async () => {
    const { fede, ed } = await contexto();
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 10 });
    await crearMarca(fede.id, ed.id, 'MOBI', { tipo: 'marcapagina', cfi: 'y', fraccion: 20 });

    expect(await marcasDe(fede.id, ed.id, 'EPUB')).toHaveLength(1);
    expect(await marcasDe(fede.id, ed.id, 'MOBI')).toHaveLength(1);
  });

  it('recorta el extracto: es para reconocer el sitio, no para guardar el libro', async () => {
    const { fede, ed } = await contexto();
    await crearMarca(fede.id, ed.id, 'EPUB', {
      tipo: 'subrayado', cfi: 'x', fraccion: 1, extracto: 'a'.repeat(MAX_EXTRACTO + 500)
    });

    const [m] = await marcasDe(fede.id, ed.id, 'EPUB');
    expect(m.extracto!.length).toBeLessThanOrEqual(MAX_EXTRACTO);
  });

  describe('lo que NO hace', () => {
    // Un marcapáginas es «esto lo miro después», que es lo contrario de haber
    // empezado. Sigue sin publicar nada.
    it('un marcapáginas no crea ninguna lectura', async () => {
      const { fede, ed } = await contexto();
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 40 });

      expect(await db.select().from(lectura)).toHaveLength(0);
    });

    it('ninguna marca mueve el progreso, ni con una lectura abierta', async () => {
      const { fede, ed } = await contexto();
      await marcarEstado(fede.id, ed.id, 'leyendo');
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 70 });
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'subrayado', cfi: 'y', fraccion: 80, extracto: 'a' });

      expect((await ultimaLectura(fede.id, ed.id))?.progresoPct).toBe(0);
    });
  });

  /**
   * Nadie subraya un párrafo de un libro que no está leyendo. Pasar páginas
   * puede ser hojear; esto no.
   */
  describe('subrayar o anotar implica «leyendo»', () => {
    it('abre una lectura si no había ninguna', async () => {
      const { fede, ed } = await contexto();
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'subrayado', cfi: 'x', fraccion: 40, extracto: 'algo' });

      const l = await ultimaLectura(fede.id, ed.id);
      expect(l?.estado).toBe('leyendo');
    });

    it('una nota hace lo mismo', async () => {
      const { fede, ed } = await contexto();
      await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'nota', cfi: 'x', fraccion: 1, extracto: 'a', texto: 'algo'
      });

      expect((await ultimaLectura(fede.id, ed.id))?.estado).toBe('leyendo');
    });

    // 'pendiente' es «quiero leerlo»; subrayarlo dice que ya no.
    it('mueve una lectura pendiente a leyendo', async () => {
      const { fede, ed } = await contexto();
      const antes = await marcarEstado(fede.id, ed.id, 'pendiente');
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'subrayado', cfi: 'x', fraccion: 5, extracto: 'a' });

      const despues = await ultimaLectura(fede.id, ed.id);
      expect(despues?.id).toBe(antes.id);
      expect(despues?.estado).toBe('leyendo');
    });

    /**
     * La lección que ya está escrita en `escribirNota`: reabrir con
     * `marcarEstado` le borra el `fin` a una lectura terminada, y volver a un
     * libro terminado a buscar una cita es corriente.
     */
    it('NO reabre una lectura terminada ni bifurca una relectura', async () => {
      const { fede, ed } = await contexto();
      const terminada = await marcarEstado(fede.id, ed.id, 'terminado');
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'subrayado', cfi: 'x', fraccion: 90, extracto: 'a' });

      const todas = await db.select().from(lectura);
      expect(todas).toHaveLength(1);
      expect(todas[0].id).toBe(terminada.id);
      expect(todas[0].estado).toBe('terminado');
      expect(todas[0].fin).not.toBeNull();
    });

    it('no toca una lectura que ya está en leyendo', async () => {
      const { fede, ed } = await contexto();
      const abierta = await marcarEstado(fede.id, ed.id, 'leyendo');
      await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'subrayado', cfi: 'x', fraccion: 5, extracto: 'a' });

      const todas = await db.select().from(lectura);
      expect(todas).toHaveLength(1);
      expect(todas[0].id).toBe(abierta.id);
    });
  });

  describe('de quién es cada marca', () => {
    it('no devuelve las de otra persona', async () => {
      const { fede, ana, ed } = await contexto();
      await crearMarca(ana.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'de ana', fraccion: 5 });

      expect(await marcasDe(fede.id, ed.id, 'EPUB')).toHaveLength(0);
      expect(await marcasDe(ana.id, ed.id, 'EPUB')).toHaveLength(1);
    });

    it('no deja borrar la de otra persona', async () => {
      const { fede, ana, ed } = await contexto();
      const suya = await crearMarca(ana.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'de ana', fraccion: 5
      });

      await expect(borrarMarca(suya.id, fede.id)).rejects.toThrow();
      expect(await marcasDe(ana.id, ed.id, 'EPUB')).toHaveLength(1);
    });

    it('borra la propia', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 5 });

      await borrarMarca(m.id, fede.id);
      expect(await marcasDe(fede.id, ed.id, 'EPUB')).toHaveLength(0);
    });
  });

  describe('validación', () => {
    it('rechaza una nota sin texto', async () => {
      const { fede, ed } = await contexto();
      await expect(crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'nota', cfi: 'x', fraccion: 1 }))
        .rejects.toThrow();
      await expect(crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'nota', cfi: 'y', fraccion: 1, texto: '   '
      })).rejects.toThrow();
    });

    it('rechaza un marcapáginas con texto', async () => {
      const { fede, ed } = await contexto();
      await expect(crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'x', fraccion: 1, texto: 'algo'
      })).rejects.toThrow();
    });

    it('rechaza un CFI vacío o desmedido, igual que la posición', async () => {
      const { fede, ed } = await contexto();
      await expect(crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: '', fraccion: 1 }))
        .rejects.toThrow();
      await expect(crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'x'.repeat(1001), fraccion: 1
      })).rejects.toThrow();
    });

    it('rechaza una fracción fuera de rango y un formato que el lector no abre', async () => {
      const { fede, ed } = await contexto();
      await expect(crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'x', fraccion: 101 }))
        .rejects.toThrow();
      await expect(crearMarca(fede.id, ed.id, 'PDF', { tipo: 'marcapagina', cfi: 'x', fraccion: 1 }))
        .rejects.toThrow();
    });

    it('un marcapáginas no se comparte: siempre queda privado', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'x', fraccion: 1, visibilidad: 'familia'
      });
      expect(m.visibilidad).toBe('privada');
    });

    it('un subrayado sí puede compartirse', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'subrayado', cfi: 'x', fraccion: 1, extracto: 'algo', visibilidad: 'familia'
      });
      expect(m.visibilidad).toBe('familia');
    });
  });

  /**
   * «MARCA · 2%» no es un marcapáginas: dentro de un mes nadie recuerda un
   * libro por su fracción. El capítulo y el arranque de la página son lo que lo
   * vuelve reconocible.
   */
  describe('de dónde salió cada marca', () => {
    it('un marcapáginas guarda su capítulo y el arranque de la página', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'x', fraccion: 2,
        capitulo: 'Canto I · Asamblea de los dioses',
        extractoPagina: 'Pero Poseidón había acudido entonces junto a los Etíopes…'
      });

      expect(m).toMatchObject({
        capitulo: 'Canto I · Asamblea de los dioses',
        extractoPagina: 'Pero Poseidón había acudido entonces junto a los Etíopes…',
        // El CHECK del motor los sigue prohibiendo, y por eso son columnas aparte.
        extracto: null,
        texto: null
      });
    });

    it('un subrayado guarda su capítulo, pero no el arranque de la página', async () => {
      const { fede, ed } = await contexto();
      // Lo que se seleccionó es más preciso que lo que se veía: si llegara un
      // `extractoPagina` en un subrayado se descarta, no se guarda al lado.
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'subrayado', cfi: 'x', fraccion: 5,
        extracto: 'conoció su modo de pensar',
        capitulo: 'Canto I · Proemio',
        extractoPagina: 'la página entera'
      });

      expect(m).toMatchObject({ capitulo: 'Canto I · Proemio', extractoPagina: null });
    });

    it('recorta el arranque de la página como recorta el extracto', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'x', fraccion: 1,
        extractoPagina: 'a'.repeat(MAX_EXTRACTO + 500)
      });

      expect(m.extractoPagina!.length).toBeLessThanOrEqual(MAX_EXTRACTO);
    });

    // Volver a marcar el mismo sitio es marcarlo una vez, pero con lo que dice
    // AHORA: un capítulo viejo sobre una marca recién guardada sería mentira.
    it('re-marcar el mismo sitio actualiza el capítulo, no lo deja viejo', async () => {
      const { fede, ed } = await contexto();
      await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'mismo', fraccion: 2, capitulo: 'Canto I'
      });
      await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'mismo', fraccion: 2, capitulo: 'Canto II',
        extractoPagina: 'otra página'
      });

      const marcas = await marcasDe(fede.id, ed.id, 'EPUB');
      expect(marcas).toHaveLength(1);
      expect(marcas[0]).toMatchObject({ capitulo: 'Canto II', extractoPagina: 'otra página' });
    });
  });

  /**
   * Un error de tipeo obligaba a borrar la nota y volver a acertarle al mismo
   * rango del libro, que es lo más difícil de repetir de toda la pantalla.
   */
  describe('corregir una nota', () => {
    it('cambia el texto y deja quieto dónde y qué se anotó', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'nota', cfi: 'x', fraccion: 9,
        extracto: 'la especia debe fluir', texto: 'ojo con esot', capitulo: 'Arrakis'
      });

      const editada = await editarNota(m.id, fede.id, '  ojo con esto  ');
      expect(editada).toMatchObject({
        texto: 'ojo con esto',
        cfi: 'x',
        extracto: 'la especia debe fluir',
        capitulo: 'Arrakis'
      });
    });

    it('no deja corregir la nota de otra persona', async () => {
      const { fede, ana, ed } = await contexto();
      const suya = await crearMarca(ana.id, ed.id, 'EPUB', {
        tipo: 'nota', cfi: 'x', fraccion: 1, texto: 'de ana'
      });

      await expect(editarNota(suya.id, fede.id, 'mío')).rejects.toThrow();
      expect((await marcasDe(ana.id, ed.id, 'EPUB'))[0].texto).toBe('de ana');
    });

    // Sin el `tipo` en el WHERE esto chocaría contra `marca_marcapagina_ck` y
    // saldría un error crudo del motor en vez de una negativa redactada.
    it('no le escribe texto a un marcapáginas', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'marcapagina', cfi: 'x', fraccion: 1
      });

      await expect(editarNota(m.id, fede.id, 'algo')).rejects.toThrow();
      expect((await marcasDe(fede.id, ed.id, 'EPUB'))[0].texto).toBeNull();
    });

    it('rechaza dejar una nota vacía', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'nota', cfi: 'x', fraccion: 1, texto: 'algo'
      });

      await expect(editarNota(m.id, fede.id, '   ')).rejects.toThrow();
      expect((await marcasDe(fede.id, ed.id, 'EPUB'))[0].texto).toBe('algo');
    });

    // La lectura se abrió al crear la nota. Corregir un tipeo no es un hecho de
    // lectura nuevo, y sobre todo no puede reabrir una lectura terminada — es la
    // lección que ya está escrita en `asumirLeyendo`.
    it('no toca la lectura', async () => {
      const { fede, ed } = await contexto();
      const m = await crearMarca(fede.id, ed.id, 'EPUB', {
        tipo: 'nota', cfi: 'x', fraccion: 1, texto: 'algo'
      });
      await marcarEstado(fede.id, ed.id, 'terminado');

      await editarNota(m.id, fede.id, 'algo corregido');
      const l = await ultimaLectura(fede.id, ed.id);
      expect(l?.estado).toBe('terminado');
      expect(l?.fin).not.toBeNull();
    });
  });

  it('el CHECK del motor es la última red, no solo la validación de la aplicación', async () => {
    const { fede, ed } = await contexto();
    // Saltea `crearMarca` a propósito: si una ruta futura escribiera directo,
    // la base tiene que negarse igual.
    await expect(db.insert(marca).values({
      usuarioId: fede.id, edicionId: ed.id, formato: 'EPUB', tipo: 'nota', cfi: 'x', fraccion: 1
    })).rejects.toThrow();
  });
});
