import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from 'svelte/server';
import Actividad from '../../src/lib/componentes/Actividad.svelte';
import { overwriteGetLocale } from '../../src/lib/paraglide/runtime.js';
import type { Evento, TipoEvento } from '../../src/lib/actividad-tipos';

/**
 * La frase del muro, tal como sale renderizada.
 *
 * Vive acá y no en el E2E porque es un problema de RENDERIZADO y no de flujo, y
 * porque en la base de E2E el muro tiene un solo renglón —una ráfaga sin título
 * enlazado—: una prueba de punta a punta pasaba sin llegar nunca a la unión
 * verbo→título, que es justo donde estaba el defecto.
 *
 * Lo que se rompió: los espacios entre trozos venían del sangrado del fichero, y
 * Svelte recorta el blanco pegado al borde de un bloque —además, un comentario
 * HTML en medio del flujo se lleva el de alrededor—. Salía
 * «AbandonóInsurgent (Divergent Trilogy, Book 2)» y «Le prestóWhere Late the
 * Sweet Birds Sanga la vecina del 4º».
 */
const base: Evento = {
  fecha: new Date('2026-03-01T10:00:00Z'), tipo: 'resena',
  actorId: 1, actorNombre: 'Marina Suárez', actorAvatar: null,
  obraId: 5, edicionId: null, titulo: 'Insurgent', refId: '7', extra: {}
};
const ev = (over: Partial<Evento> = {}): Evento => ({ ...base, ...over });

/**
 * El texto que leería una persona: sin etiquetas y sin inventar separadores.
 *
 * Sale en MINÚSCULA aunque en `/perfil/[id]` se vea capitalizado: la mayúscula
 * inicial de esa pantalla la pone `::first-letter`, que es presentación y no
 * contenido. Lo que se comprueba acá son los separadores.
 */
function frase(evento: Evento, mostrarActor = true): string {
  const { body } = render(Actividad, { props: { eventos: [evento], mostrarActor } });
  const parrafo = /<p[^>]*>(.*?)<\/p>/s.exec(body)?.[1] ?? '';
  return parrafo.replace(/<!--.*?-->/gs, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

describe('la frase renderizada', () => {
  it('separa el verbo del título', () => {
    expect(frase(ev({ tipo: 'abandono' }), false)).toBe('abandonó Insurgent');
  });

  it('separa el nombre del actor del verbo', () => {
    expect(frase(ev({ tipo: 'abandono' }))).toBe('Marina Suárez abandonó Insurgent');
  });

  it('separa el título del destinatario de texto libre', () => {
    const f = frase(ev({
      tipo: 'presto', titulo: 'Where Late the Sweet Birds Sang',
      extra: { aUsuarioId: null, aNombre: null, aTexto: 'la vecina del 4º' }
    }), false);
    expect(f).toBe('le prestó Where Late the Sweet Birds Sang a la vecina del 4º');
  });

  it('separa el título del destinatario que es una cuenta', () => {
    const f = frase(ev({
      tipo: 'devolvio', titulo: 'El círculo oscuro',
      extra: { aUsuarioId: 9, aNombre: 'Tomás Rey', aTexto: null }
    }), false);
    expect(f).toBe('recuperó El círculo oscuro de Tomás Rey');
  });

  it('separa el libro de la lista a la que se agregó', () => {
    const f = frase(ev({
      tipo: 'lista_item', titulo: 'Leal', extra: { lista: 'Para el verano', listaId: 3 }
    }), false);
    expect(f).toBe('agregó Leal a Para el verano');
  });

  /*
    El inglés, que es el motivo por el que la frase dejó de armarse por partes.

    Con el armado anterior —sujeto + verbo + objeto + preposición + destino— una
    traducción pieza a pieza habría dado «got back Insurgent from Tomás Rey»: el
    inglés parte el verbo en dos y mete el objeto en el medio, y la plantilla no
    tenía dónde decirlo. Ahora el orden viene del mensaje, así que esto es lo que
    demuestra que el cambio compró algo.
  */
  describe('en inglés', () => {
    beforeEach(() => overwriteGetLocale(() => 'en'));
    afterEach(() => overwriteGetLocale(() => 'es'));

    it('parte el verbo y mete el objeto en el medio', () => {
      const f = frase(ev({
        tipo: 'devolvio', titulo: 'El círculo oscuro',
        extra: { aUsuarioId: 9, aNombre: 'Tomás Rey', aTexto: null }
      }), false);
      expect(f).toBe('got El círculo oscuro back from Tomás Rey');
    });

    it('y el título del libro NO se traduce', () => {
      // Es la línea que separa interfaz de contenido, y conviene tenerla fijada:
      // el muro habla en inglés de un libro que sigue llamándose como se llama.
      expect(frase(ev({ tipo: 'abandono' }), false)).toBe('gave up on Insurgent');
    });

    it('tampoco pega dos trozos', () => {
      const f = frase(ev({
        tipo: 'presto', titulo: 'Where Late the Sweet Birds Sang',
        extra: { aUsuarioId: null, aNombre: null, aTexto: 'the neighbour upstairs' }
      }));
      expect(f).toBe('Marina Suárez lent Where Late the Sweet Birds Sang to the neighbour upstairs');
    });
  });

  it('ningún tipo pega dos trozos ni deja un espacio suelto', () => {
    const tipos: TipoEvento[] = [
      'alta', 'baja', 'pendiente', 'empezo', 'termino', 'abandono',
      'resena', 'nota', 'lista', 'lista_item', 'presto', 'devolvio', 'recomendo'
    ];
    for (const tipo of tipos) {
      const f = frase(ev({
        tipo,
        extra: {
          cuantos: 1, muestra: [], lista: 'Verano', listaId: 3,
          aUsuarioId: 9, aNombre: 'Tomás Rey', aTexto: null
        }
      }));
      // Una minúscula pegada a una mayúscula es la firma del defecto:
      // «abandonóInsurgent», «SangA la vecina».
      expect(f, `«${f}» pega dos trozos`).not.toMatch(/[a-záéíóúñ][A-ZÁÉÍÓÚÑ]/);
      expect(f, `«${f}» tiene espacios de más`).not.toMatch(/ {2}/);
      expect(f.trim(), `«${f}» empieza o termina con espacio`).toBe(f);
    }
  });
});
