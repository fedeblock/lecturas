import { afterEach, describe, expect, it, vi } from 'vitest';
import { nombreDeInstalacion, partirMarca } from '../../src/lib/nombre';
import { nombreApp } from '../../src/lib/server/nombre';
import { GET as manifiesto } from '../../src/routes/manifest.webmanifest/+server';

afterEach(() => vi.unstubAllEnvs());

describe('el nombre de la instalación', () => {
  it('sin configurar es Lecturas', () => {
    for (const v of [undefined, '', '   ']) expect(nombreDeInstalacion(v)).toBe('Lecturas');
  });

  it('respeta el configurado, sin espacios sobrantes ni saltos', () => {
    expect(nombreDeInstalacion('  Mi   Biblioteca \n')).toBe('Mi Biblioteca');
    expect(nombreDeInstalacion('x'.repeat(200))).toHaveLength(40);
  });

  it('lo toma de NOMBRE_APP', () => {
    vi.stubEnv('NOMBRE_APP', 'CasaLibros');
    expect(nombreApp()).toBe('CasaLibros');
  });

  // La marca de dos tonos solo tiene sentido en un nombre compuesto sin espacios.
  it.each([
    ['CasaLibros', 'Casa', 'Libros'],
    ['Lecturas', '', 'Lecturas'],
    ['Mi Biblioteca', '', 'Mi Biblioteca'],
    ['OPDS', '', 'OPDS']
  ])('parte la marca «%s»', (nombre, apagado, pleno) => {
    expect(partirMarca(nombre)).toEqual({ apagado, pleno });
  });

  it('el manifiesto del teléfono lleva el nombre', async () => {
    vi.stubEnv('NOMBRE_APP', 'CasaLibros');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (manifiesto as any)({});
    expect(r.headers.get('content-type')).toContain('application/manifest+json');
    const m = await r.json();
    expect(m).toMatchObject({ name: 'CasaLibros', short_name: 'CasaLibros', start_url: '/' });
    expect(m.icons).toHaveLength(2);
  });
});
