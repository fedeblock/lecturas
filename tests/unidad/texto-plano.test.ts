import { describe, it, expect } from 'vitest';
import { aTextoPlano } from '../../src/lib/server/calibre/leer-metadata';

describe('aTextoPlano', () => {
  it('deja intacto un texto que ya es plano', () => {
    expect(aTextoPlano('Una sola opción puede transformarte.'))
      .toBe('Una sola opción puede transformarte.');
  });

  it('quita las etiquetas en línea sin dejar rastro', () => {
    expect(aTextoPlano('El libro <i>Divergente</i> de <strong>Roth</strong>'))
      .toBe('El libro Divergente de Roth');
  });

  it('convierte los cierres de bloque en saltos de línea', () => {
    expect(aTextoPlano('<p>Primer párrafo.</p><p>Segundo párrafo.</p>'))
      .toBe('Primer párrafo.\nSegundo párrafo.');
  });

  it('convierte <br> en salto de línea, con y sin barra', () => {
    expect(aTextoPlano('Uno<br/>Dos<br>Tres<BR />Cuatro'))
      .toBe('Uno\nDos\nTres\nCuatro');
  });

  it('abre un salto en cada <li> para que las listas no queden pegadas', () => {
    expect(aTextoPlano('<ul><li>Uno</li><li>Dos</li></ul>'))
      .toBe('Uno\nDos');
  });

  it('colapsa los saltos de línea múltiples en uno solo', () => {
    expect(aTextoPlano('<p>Uno.</p>\n\n<br/><br/>\n<p>Dos.</p>'))
      .toBe('Uno.\nDos.');
  });

  it('decodifica las entidades nombradas y numéricas', () => {
    expect(aTextoPlano('Tom &amp; Jerry &quot;otra&quot; &#39;cosa&#39;'))
      .toBe('Tom & Jerry "otra" \'cosa\'');
    // Las tres entidades numéricas más frecuentes de la biblioteca real
    // (&#243; &#237; &#225;) son vocales acentuadas.
    expect(aTextoPlano('Ma&#241;ana la habitaci&#243;n')).toBe('Mañana la habitación');
    expect(aTextoPlano('guion &mdash; largo &#8212; otra vez')).toBe('guion — largo — otra vez');
    expect(aTextoPlano('&#x41;&#x42;')).toBe('AB');
  });

  it('trata &nbsp; como un espacio normal', () => {
    expect(aTextoPlano('dos&nbsp;palabras y&#160;otra')).toBe('dos palabras y otra');
  });

  // Decodificar en una sola pasada: encadenar reemplazos convertiría
  // "&amp;lt;" en "<" (doble decodificación), que es justo lo que un texto
  // escapado a mano quiere evitar.
  it('no decodifica dos veces', () => {
    expect(aTextoPlano('&amp;lt;p&amp;gt;')).toBe('&lt;p&gt;');
  });

  it('deja en paz una entidad que no conoce', () => {
    expect(aTextoPlano('cinco &euro; y &noesunaentidad;')).toBe('cinco &euro; y &noesunaentidad;');
  });

  // Medido contra la biblioteca real: 0 de 2001 sinopsis tienen un "<"
  // suelto tras quitar las etiquetas, pero el regex exige una letra detrás
  // del "<" para que una comparación en prosa no se coma media frase.
  it('no se come un "menor que" usado como comparación', () => {
    expect(aTextoPlano('si a < b and c > d entonces')).toBe('si a < b and c > d entonces');
  });

  it('devuelve cadena vacía cuando no queda nada de texto', () => {
    expect(aTextoPlano('<p></p>')).toBe('');
    expect(aTextoPlano('   ')).toBe('');
  });

  it('colapsa espacios repetidos sin tocar los saltos', () => {
    expect(aTextoPlano('<p>Uno   dos</p>   <p>tres</p>')).toBe('Uno dos\ntres');
  });

  it('quita los comentarios HTML enteros', () => {
    expect(aTextoPlano('antes<!-- esto no se ve -->después')).toBe('antesdespués');
  });
});
