import { describe, it, expect } from 'vitest';
import {
  aplanarIndice, indiceUtil, rotuloDesdeRuta, rotuloDesdeDocumento, derivarIndiceDelSpine
} from '../../src/lib/lector/indice';

describe('aplanarIndice', () => {
  it('deja una lista plana como está', () => {
    expect(aplanarIndice([
      { label: 'Uno', href: 'a.xhtml' },
      { label: 'Dos', href: 'b.xhtml' }
    ])).toEqual([
      { clave: '0', label: 'Uno', href: 'a.xhtml', nivel: 0 },
      { clave: '1', label: 'Dos', href: 'b.xhtml', nivel: 0 }
    ]);
  });

  // El defecto original: un libro con partes mostraba solo las partes, y sus
  // capítulos no se podían alcanzar desde el riel.
  it('saca a la superficie los capítulos anidados, en orden de lectura', () => {
    const plano = aplanarIndice([
      {
        label: 'Primera parte',
        href: 'p1.xhtml',
        subitems: [
          { label: 'Capítulo 1', href: 'c1.xhtml' },
          { label: 'Capítulo 2', href: 'c2.xhtml' }
        ]
      },
      { label: 'Segunda parte', href: 'p2.xhtml', subitems: [{ label: 'Capítulo 3', href: 'c3.xhtml' }] }
    ]);

    expect(plano.map((i) => i.label)).toEqual([
      'Primera parte', 'Capítulo 1', 'Capítulo 2', 'Segunda parte', 'Capítulo 3'
    ]);
    expect(plano.map((i) => i.nivel)).toEqual([0, 1, 1, 0, 1]);
  });

  // La otra mitad del defecto: `href` como clave de un `{#each}` reventaba la
  // lista, porque el encabezado de una parte y su primer capítulo suelen
  // apuntar al mismo fichero.
  it('da claves únicas aunque dos entradas compartan el href', () => {
    const plano = aplanarIndice([
      { label: 'Parte I', href: 'mismo.xhtml', subitems: [{ label: 'Capítulo 1', href: 'mismo.xhtml' }] }
    ]);

    expect(plano).toHaveLength(2);
    expect(new Set(plano.map((i) => i.clave)).size).toBe(2);
  });

  it('salta el nodo sin destino pero recorre sus hijos', () => {
    const plano = aplanarIndice([
      { label: 'Parte sin enlace', subitems: [{ label: 'Capítulo 1', href: 'c1.xhtml' }] }
    ]);

    expect(plano.map((i) => i.label)).toEqual(['Capítulo 1']);
    // Nivel 1 y no 0: la sangría refleja el libro, no cuántos renglones
    // sobrevivieron al filtro.
    expect(plano[0].nivel).toBe(1);
  });

  it('aguanta un índice ausente, vacío o con nodos incompletos', () => {
    expect(aplanarIndice(null)).toEqual([]);
    expect(aplanarIndice(undefined)).toEqual([]);
    expect(aplanarIndice([])).toEqual([]);
    expect(aplanarIndice([{ label: 'Sin href' }, { href: 'sin-label.xhtml' }])).toEqual([]);
    expect(aplanarIndice([{ label: 'Con hijos nulos', href: 'a.xhtml', subitems: null }]))
      .toHaveLength(1);
  });

  it('baja más de dos niveles sin perder nada', () => {
    const plano = aplanarIndice([
      {
        label: 'Libro', href: 'l.xhtml',
        subitems: [{
          label: 'Parte', href: 'p.xhtml',
          subitems: [{ label: 'Capítulo', href: 'c.xhtml', subitems: [{ label: 'Sección', href: 's.xhtml' }] }]
        }]
      }
    ]);

    expect(plano.map((i) => i.nivel)).toEqual([0, 1, 2, 3]);
  });
});

describe('indiceUtil', () => {
  it('una sola entrada no es un índice, es un enlace', () => {
    // El caso de «Odisea»: `toc` devuelve sólo «Inicio» y el panel queda inútil.
    expect(indiceUtil([{ clave: '0', label: 'Inicio', href: 'i.xhtml', nivel: 0 }])).toBe(false);
    expect(indiceUtil([])).toBe(false);
  });

  it('dos o más sí', () => {
    expect(indiceUtil([
      { clave: '0', label: 'I', href: 'a.xhtml', nivel: 0 },
      { clave: '1', label: 'II', href: 'b.xhtml', nivel: 0 }
    ])).toBe(true);
  });
});

describe('rotuloDesdeRuta', () => {
  it('se queda con el nombre del fichero, sin carpetas ni extensión', () => {
    expect(rotuloDesdeRuta('OEBPS/Text/capitulo-07.xhtml', 6)).toBe('Capitulo 07');
  });

  it('cambia guiones y subrayados por espacios', () => {
    expect(rotuloDesdeRuta('a/b/la_odisea-canto_i.html', 0)).toBe('La odisea canto i');
  });

  it('no toca el resto de las mayúsculas: el fichero puede YA ser el título', () => {
    expect(rotuloDesdeRuta('Text/La Odisea.xhtml', 0)).toBe('La Odisea');
  });

  it('descarta fragmento y consulta', () => {
    expect(rotuloDesdeRuta('t/ch3.xhtml#inicio', 2)).toBe('Ch3');
    expect(rotuloDesdeRuta('t/ch4.xhtml?v=2', 3)).toBe('Ch4');
  });

  it('cae al número de sección cuando no queda nada legible', () => {
    expect(rotuloDesdeRuta('.xhtml', 4)).toBe('Sección 5');
    expect(rotuloDesdeRuta('a/b/', 0)).toBe('Sección 1');
  });
});

describe('derivarIndiceDelSpine', () => {
  it('da una entrada por sección, en orden y al mismo nivel', () => {
    // `id` y no `href`: así construye epub.js las secciones del spine
    // (`id: item.href`). Leerlo mal dejaba el índice derivado vacío.
    const plano = derivarIndiceDelSpine([
      { id: 'Text/cover.xhtml' },
      { id: 'Text/ch01.xhtml' },
      { id: 'Text/ch02.xhtml' }
    ]);

    expect(plano.map((i) => i.label)).toEqual(['Cover', 'Ch01', 'Ch02']);
    expect(plano.map((i) => i.nivel)).toEqual([0, 0, 0]);
    expect(plano.map((i) => i.href)).toEqual(['Text/cover.xhtml', 'Text/ch01.xhtml', 'Text/ch02.xhtml']);
  });

  it('las claves son únicas aunque dos secciones compartan ruta', () => {
    const plano = derivarIndiceDelSpine([{ id: 'a.xhtml' }, { id: 'a.xhtml' }]);
    expect(new Set(plano.map((i) => i.clave)).size).toBe(2);
  });

  it('salta las secciones sin ruta sin dejar huecos en la numeración', () => {
    const plano = derivarIndiceDelSpine([{ id: null }, { id: 'b.xhtml' }, {}]);
    expect(plano).toHaveLength(1);
    expect(plano[0].clave).toBe('0');
  });

  it('acepta `href` como alternativa, por si otro formato lo llama así', () => {
    expect(derivarIndiceDelSpine([{ href: 'x/ch09.xhtml' }])[0].label).toBe('Ch09');
  });

  it('aguanta nulo y vacío', () => {
    expect(derivarIndiceDelSpine(null)).toEqual([]);
    expect(derivarIndiceDelSpine(undefined)).toEqual([]);
    expect(derivarIndiceDelSpine([])).toEqual([]);
  });
});

describe('rotuloDesdeDocumento', () => {
  // Un documento de mentira con lo único que la función usa. Sin DOM: el módulo
  // es lógica pura y las pruebas corren en Node.
  const doc = (encabezado: string | null) => ({
    querySelector: (_sel: string) => (encabezado === null ? null : { textContent: encabezado })
  });

  it('toma el primer encabezado, sea del nivel que sea', () => {
    // `querySelector` con la lista de los seis niveles ya devuelve el primero
    // del documento, sea h1 o h4: eso lo resuelve el navegador, no esta función.
    expect(rotuloDesdeDocumento(doc('Canto I'))).toBe('Canto I');
  });

  it('normaliza los espacios que trae el marcado', () => {
    expect(rotuloDesdeDocumento(doc('\n  Canto\n   I  \n'))).toBe('Canto I');
  });

  it('devuelve null si no hay encabezado o está vacío', () => {
    expect(rotuloDesdeDocumento(doc(null))).toBeNull();
    expect(rotuloDesdeDocumento(doc('   '))).toBeNull();
  });
});
