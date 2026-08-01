import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dobles = vi.hoisted(() => ({
  crearCliente: vi.fn(() => ({ espacio: 'prueba', dimensiones: 2, embed: vi.fn() })),
  procesar: vi.fn(),
  cerrarDb: vi.fn()
}));

vi.mock('../../src/lib/server/busqueda/openrouter-embeddings', () => ({
  crearClienteOpenRouter: dobles.crearCliente
}));
vi.mock('../../src/lib/server/busqueda/procesador-indexacion', () => ({
  procesarIndexacionPendiente: dobles.procesar
}));
vi.mock('../../src/lib/server/db', () => ({
  cliente: { end: dobles.cerrarDb }
}));

const salida = vi.spyOn(console, 'log').mockImplementation(() => undefined);
const errores = vi.spyOn(console, 'error').mockImplementation(() => undefined);

async function ejecutarCli() {
  vi.resetModules();
  await import('../../scripts/indexar-pendientes');
}

beforeEach(() => {
  vi.clearAllMocks();
  process.exitCode = undefined;
});

afterEach(() => {
  process.exitCode = undefined;
});

describe('CLI de indexación semántica pendiente', () => {
  it('imprime el informe y cierra el cliente PostgreSQL al terminar con trabajo', async () => {
    const informe = { reclamados: 1, completados: 1, reintentados: 0 };
    dobles.procesar.mockResolvedValueOnce(informe);

    await ejecutarCli();

    expect(salida).toHaveBeenCalledWith(JSON.stringify(informe));
    expect(dobles.cerrarDb).toHaveBeenCalledOnce();
    expect(process.exitCode).toBeUndefined();
  });

  it('cierra el cliente PostgreSQL también cuando la cola está vacía', async () => {
    const informe = { reclamados: 0, completados: 0, reintentados: 0 };
    dobles.procesar.mockResolvedValueOnce(informe);

    await ejecutarCli();

    expect(salida).toHaveBeenCalledWith(JSON.stringify(informe));
    expect(dobles.cerrarDb).toHaveBeenCalledOnce();
    expect(process.exitCode).toBeUndefined();
  });

  it('informa el error, marca salida fallida y cierra PostgreSQL', async () => {
    dobles.procesar.mockRejectedValueOnce(new Error('proveedor caído'));

    await ejecutarCli();

    expect(errores).toHaveBeenCalledWith('proveedor caído');
    expect(process.exitCode).toBe(1);
    expect(dobles.cerrarDb).toHaveBeenCalledOnce();
  });
});
