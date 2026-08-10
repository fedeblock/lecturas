import { describe, expect, it } from 'vitest';
import { origenDeFuente } from '../../src/lib/server/catalogo/tags';

describe('origenDeFuente', () => {
  it('marca como de Calibre solo lo que viene de Calibre', () => {
    expect(origenDeFuente('calibre')).toBe('calibre');
  });

  it('protege como escrito a mano lo que decidió una persona', () => {
    expect(origenDeFuente('csv')).toBe('usuario');
    expect(origenDeFuente('manual')).toBe('usuario');
    expect(origenDeFuente('scan-sin-metadata')).toBe('usuario');
  });

  it('NO da la protección de usuario a un proveedor bibliográfico', () => {
    // `de_usuario` no lo retira nadie. Por `altaLibro` pasan las altas
    // confirmadas desde un proveedor, con su nombre en `fuente`: por descarte
    // heredarían la protección más fuerte del modelo sin merecerla.
    for (const fuente of ['google-books', 'open-library', 'inventaire', 'goodreads']) {
      expect(origenDeFuente(fuente)).toBe('enriquecimiento');
    }
  });

  it('trata una fuente futura desconocida como enriquecimiento, no como usuario', () => {
    expect(origenDeFuente('bne')).toBe('enriquecimiento');
  });
});
