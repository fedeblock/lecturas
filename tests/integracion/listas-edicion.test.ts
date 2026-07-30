import { describe, it, expect, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, type Visibilidad } from '../../src/lib/server/db/schema';
import {
  crearLista, agregarALista, listasVisibles,
  borrarLista, editarLista, etiquetasDeLista, resumenBorrado
} from '../../src/lib/server/social/listas';
import { mkdtempSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  guardarImagenSubida, borrarImagenSubida, rutaImagenSubida, BYTES_MAXIMOS
} from '../../src/lib/server/imagenes';
import { limpiarTablas } from '../ayudas/db';

describe('esquema de listas editables', () => {
  beforeEach(limpiarTablas);

  it('tiene el vocabulario de etiquetas de lista, separado del de Calibre', async () => {
    const filas = await db.execute(sql`
      select tablename from pg_tables
      where schemaname = 'public' and tablename in ('etiqueta_lista', 'lista_etiqueta', 'tag')
      order by 1
    `);
    expect(filas.map((f) => f.tablename)).toEqual(['etiqueta_lista', 'lista_etiqueta', 'tag']);
  });

  it('no deja dos etiquetas de lista con el mismo nombre normalizado', async () => {
    await db.execute(sql`insert into etiqueta_lista (nombre, nombre_norm) values ('Regalos', 'regalos')`);
    await expect(
      db.execute(sql`insert into etiqueta_lista (nombre, nombre_norm) values ('regalos', 'regalos')`)
    ).rejects.toThrow();
  });
});

describe('borrar y editar listas', () => {
  beforeEach(limpiarTablas);

  async function unaLista(opciones: { colaborativa?: boolean; visibilidad?: Visibilidad } = {}) {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [fede] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
    }).returning();
    const [ana] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id
    }).returning();

    const [obra1] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    const [obra2] = await db.insert(obra)
      .values({ tituloCanonico: 'Rayuela', tituloNorm: 'rayuela' }).returning();

    const l = await crearLista(fede.id, 'Para el verano', opciones);
    return { fede, ana, lista: l, obra1, obra2 };
  }

  it('el dueño puede borrar su lista, y con ella sus ítems', async () => {
    const { fede, lista: l, obra1 } = await unaLista();
    await agregarALista(fede, l.id, obra1.id);
    await borrarLista(fede, l.id);
    expect(await listasVisibles(fede.id)).toEqual([]);
    const items = await db.execute(sql`select count(*) as n from lista_item`);
    expect(Number(items[0].n)).toBe(0);
  });

  it('el dueño puede borrarla AUNQUE sea colaborativa y tenga libros de otros', async () => {
    // Es el pedido explícito: colaborar es agregar libros, no impedir que el
    // dueño disponga de su lista.
    const { fede, ana, lista: l, obra1 } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await agregarALista(ana, l.id, obra1.id);
    await expect(borrarLista(fede, l.id)).resolves.toBeDefined();
  });

  it('un colaborador NO puede borrar la lista ajena', async () => {
    const { ana, lista: l } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await expect(borrarLista(ana, l.id)).rejects.toThrow();
  });

  it('borrar devuelve la imagen que había, para poder borrar el fichero', async () => {
    // Sin esto el fichero queda huérfano en el volumen para siempre.
    const { fede, lista: l } = await unaLista();
    await db.execute(sql`update lista set imagen_ruta = 'abc123.webp' where id = ${l.id}`);
    expect(await borrarLista(fede, l.id)).toEqual({ imagenRuta: 'abc123.webp' });
  });

  it('el dueño edita nombre, descripción, visibilidad y colaborativa', async () => {
    const { fede, lista: l } = await unaLista();
    const editada = await editarLista(fede, l.id, {
      nombre: 'Para el invierno', descripcion: 'Novela negra',
      visibilidad: 'familia', colaborativa: true
    });
    expect(editada).toMatchObject({
      nombre: 'Para el invierno', descripcion: 'Novela negra',
      visibilidad: 'familia', colaborativa: true
    });
  });

  it('un colaborador NO puede editar la lista ajena', async () => {
    const { ana, lista: l } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await expect(editarLista(ana, l.id, { nombre: 'Mía ahora' })).rejects.toThrow();
  });

  it('rechaza un nombre vacío en vez de dejar la lista sin nombre', async () => {
    const { fede, lista: l } = await unaLista();
    await expect(editarLista(fede, l.id, { nombre: '   ' })).rejects.toThrow();
  });

  it('reutiliza una etiqueta existente en vez de duplicarla', async () => {
    const { fede, ana, lista: l } = await unaLista();
    const otra = await crearLista(ana.id, 'Otra');
    await editarLista(fede, l.id, { nombre: 'A', etiquetas: ['Regalos', 'Playa'] });
    // Distinta caja, misma etiqueta: el vocabulario se normaliza.
    await editarLista(ana, otra.id, { nombre: 'B', etiquetas: ['regalos'] });

    const total = await db.execute(sql`select count(*) as n from etiqueta_lista`);
    expect(Number(total[0].n)).toBe(2);
    expect((await etiquetasDeLista(otra.id)).map((e) => e.nombre)).toEqual(['Regalos']);
  });

  it('editar las etiquetas reemplaza el conjunto, no lo acumula', async () => {
    const { fede, lista: l } = await unaLista();
    await editarLista(fede, l.id, { nombre: 'A', etiquetas: ['Playa', 'Verano'] });
    await editarLista(fede, l.id, { nombre: 'A', etiquetas: ['Playa'] });
    expect((await etiquetasDeLista(l.id)).map((e) => e.nombre)).toEqual(['Playa']);
  });

  it('el resumen del aviso cuenta los ítems de OTROS, con sus nombres', async () => {
    // El aviso tiene que decir qué se destruye con números concretos: en una
    // colaborativa lo que se pierde es trabajo de otra persona.
    const { fede, ana, lista: l, obra1, obra2 } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await agregarALista(fede, l.id, obra1.id);
    await agregarALista(ana, l.id, obra2.id);

    expect(await resumenBorrado(l.id, fede.id)).toEqual({
      items: 2, deOtros: 1, nombresDeOtros: ['Ana']
    });
  });

  it('el resumen de una lista vacía no inventa una consecuencia', async () => {
    const { fede, lista: l } = await unaLista();
    expect(await resumenBorrado(l.id, fede.id)).toEqual({
      items: 0, deOtros: 0, nombresDeOtros: []
    });
  });
});

describe('imagen de una lista', () => {
  const dir = mkdtempSync(join(tmpdir(), 'listas-img-'));

  // Un PNG real de 4×4, empotrado: unos bytes inventados no probarían nada,
  // porque justamente lo que se comprueba es que sharp los decodifique.
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
    'base64'
  );

  const comoFichero = (bytes: Buffer, nombre = 'foto.png', tipo = 'image/png') =>
    new File([new Uint8Array(bytes)], nombre, { type: tipo });

  it('el largo del nombre lo decide quien llama, no la función', async () => {
    // Las portadas externas comparten directorio con las que descarga el
    // enriquecimiento, nombradas con el SHA-256 de su URL, y
    // `miniaturaPortadaExterna` exige esa forma exacta: una subida con nombre
    // de 32 se guardaba bien y se rechazaba al servirla.
    const corto = await guardarImagenSubida(comoFichero(PNG), dir);
    const largo = await guardarImagenSubida(comoFichero(PNG), dir, { bytesNombre: 32 });
    expect(corto).toMatch(/^[a-f0-9]{32}\.webp$/);
    expect(largo).toMatch(/^[a-f0-9]{64}\.webp$/);
    expect(rutaImagenSubida(largo, dir)).not.toBeNull();
  });

  it('guarda la imagen como webp con un nombre puesto por el servidor', async () => {
    const nombre = await guardarImagenSubida(comoFichero(PNG), dir);
    // El nombre del usuario no sobrevive: sería una travesía de directorios
    // esperando a pasar.
    expect(nombre).not.toContain('foto');
    expect(nombre).toMatch(/^[a-f0-9]{32}\.webp$/);
    expect(existsSync(join(dir, nombre))).toBe(true);
  });

  it('lo guardado es un webp de verdad, no los bytes recibidos', async () => {
    const nombre = await guardarImagenSubida(comoFichero(PNG), dir);
    const guardado = readFileSync(join(dir, nombre));
    // Cabecera RIFF....WEBP
    expect(guardado.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(guardado.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(guardado.equals(PNG)).toBe(false);
  });

  it('rechaza lo que no es una imagen, aunque el navegador diga que lo es', async () => {
    // El Content-Type lo pone el cliente y puede mentir: la decisión la toma
    // sharp al intentar decodificar.
    const falso = comoFichero(Buffer.from('MZ\x90\x00 no soy un png'), 'foto.png', 'image/png');
    await expect(guardarImagenSubida(falso, dir)).rejects.toThrow(/imagen/i);
  });

  it('no deja un temporal tirado cuando el fichero no era una imagen', async () => {
    const antes = readdirSync(dir).length;
    await expect(guardarImagenSubida(comoFichero(Buffer.from('basura')), dir)).rejects.toThrow();
    expect(readdirSync(dir).length).toBe(antes);
  });

  it('rechaza un fichero por encima del tope ANTES de decodificarlo', async () => {
    // Una imagen puede ser chica comprimida y enorme en memoria, así que el
    // primer filtro es el tamaño del fichero.
    const enorme = comoFichero(Buffer.alloc(BYTES_MAXIMOS + 1));
    await expect(guardarImagenSubida(enorme, dir)).rejects.toThrow(/pesa/i);
  });

  it('borra el fichero, y no revienta si ya no está', () => {
    expect(() => borrarImagenSubida('inexistente.webp', dir)).not.toThrow();
    expect(() => borrarImagenSubida(null, dir)).not.toThrow();
  });

  it('no deja salir del directorio con un nombre con ../', () => {
    // El nombre sale de la base y lo puso el servidor, pero se valida igual:
    // es la misma disciplina que `resolverDentroDeBiblioteca` con las portadas.
    expect(rutaImagenSubida('../../etc/passwd', dir)).toBeNull();
    expect(rutaImagenSubida('a/b.webp', dir)).toBeNull();
    // Solo se acepta la forma exacta que genera el servidor.
    expect(rutaImagenSubida('abc.webp', dir)).toBeNull();
    const valido = 'a'.repeat(32) + '.webp';
    expect(rutaImagenSubida(valido, dir)).toBe(join(dir, valido));
  });
});
