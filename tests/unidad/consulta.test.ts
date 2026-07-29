import { describe, it, expect } from 'vitest';
import { analizarConsulta, componerConsulta } from '../../src/lib/server/busqueda/consulta';

describe('analizarConsulta', () => {
  it('separa un prefijo del texto libre', () => {
    expect(analizarConsulta('author:Bronner utopía')).toEqual({
      autor: 'Bronner', texto: 'utopía'
    });
  });

  it('acepta los prefijos en español y en inglés como sinónimos', () => {
    // La interfaz es española, pero quien viene de Calibre ya tiene la
    // sintaxis inglesa en los dedos.
    for (const [es, en] of [
      ['autor:borges', 'author:borges'],
      ['titulo:dune', 'title:dune'],
      ['editorial:anagrama', 'publisher:anagrama'],
      ['etiqueta:ensayo', 'tag:ensayo'],
      ['idioma:spa', 'language:spa'],
      ['anio:1995', 'year:1995']
    ]) {
      expect(analizarConsulta(es)).toEqual(analizarConsulta(en));
    }
  });

  it('ignora acentos y mayúsculas en el prefijo', () => {
    expect(analizarConsulta('Año:1995')).toEqual(analizarConsulta('anio:1995'));
    expect(analizarConsulta('AUTOR:borges')).toEqual({ autor: 'borges', texto: '' });
  });

  it('respeta las comillas para un valor con espacios', () => {
    expect(analizarConsulta('editorial:"Fondo de Cultura" ensayo')).toEqual({
      editorial: 'Fondo de Cultura', texto: 'ensayo'
    });
    // Con las comillas envolviendo el par entero también: un teclado de
    // teléfono las pone donde le parece.
    expect(analizarConsulta('"autor:García Márquez"')).toEqual({
      autor: 'García Márquez', texto: ''
    });
  });

  it('entiende un rango de años y un año suelto', () => {
    expect(analizarConsulta('anio:1990-1999')).toMatchObject({
      anioDesde: 1990, anioHasta: 1999
    });
    expect(analizarConsulta('anio:1995')).toMatchObject({ anio: 1995 });
  });

  it('trata un prefijo desconocido como texto, sin fallar', () => {
    // Rechazar la consulta obligaría a explicar una sintaxis que nadie pidió
    // aprender, y buscar dos puntos literales es legítimo.
    expect(analizarConsulta('http://ejemplo.com')).toEqual({
      texto: 'http://ejemplo.com'
    });
    expect(analizarConsulta('nota:algo')).toEqual({ texto: 'nota:algo' });
  });

  it('trata un año ilegible como texto en vez de descartarlo en silencio', () => {
    expect(analizarConsulta('anio:mil')).toEqual({ texto: 'anio:mil' });
  });

  it('ignora un prefijo sin valor', () => {
    expect(analizarConsulta('autor:')).toEqual({ texto: 'autor:' });
  });

  it('no confunde los dos puntos del principio con un prefijo', () => {
    expect(analizarConsulta(':algo')).toEqual({ texto: ':algo' });
  });

  it('con el mismo prefijo repetido gana el último', () => {
    // Escribir dos autores es casi siempre corregirse a mitad de frase.
    expect(analizarConsulta('autor:borges autor:cortazar')).toEqual({
      autor: 'cortazar', texto: ''
    });
  });

  it('devuelve texto vacío para una consulta vacía', () => {
    expect(analizarConsulta('')).toEqual({ texto: '' });
    expect(analizarConsulta('   ')).toEqual({ texto: '' });
  });

  it('combina varios prefijos con texto libre', () => {
    expect(analizarConsulta('autor:borges idioma:spa anio:1949 ficciones')).toEqual({
      autor: 'borges', idioma: 'spa', anio: 1949, texto: 'ficciones'
    });
  });
});

describe('componerConsulta', () => {
  it('vuelve a escribir los filtros como la consulta que los produjo', () => {
    // El formulario avanzado y la caja de texto son la MISMA cosa: lo que se
    // elige en los desplegables se escribe en la caja, así que la consulta
    // siempre se puede copiar, compartir y volver a editar a mano.
    const cruda = 'autor:borges idioma:spa anio:1949 ficciones';
    expect(analizarConsulta(componerConsulta(analizarConsulta(cruda))))
      .toEqual(analizarConsulta(cruda));
  });

  it('pone comillas cuando el valor lleva espacios', () => {
    expect(componerConsulta({ texto: '', editorial: 'Fondo de Cultura' }))
      .toBe('editorial:"Fondo de Cultura"');
  });

  it('escribe el rango de años con guion', () => {
    expect(componerConsulta({ texto: '', anioDesde: 1990, anioHasta: 1999 }))
      .toBe('anio:1990-1999');
  });

  it('deja el texto libre al final, para que se siga leyendo como una frase', () => {
    expect(componerConsulta({ texto: 'utopía', autor: 'Bronner' }))
      .toBe('autor:Bronner utopía');
  });
});
