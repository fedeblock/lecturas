import { afterEach, describe, expect, it, vi } from 'vitest';

const decodificarConRestricciones = vi.fn();

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints = decodificarConRestricciones;
  }
}));

import { iniciarCamara } from '../../src/lib/client/escaneo/camara';

function streamDePrueba() {
  return { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
}

function videoDePrueba() {
  return { srcObject: null, play: vi.fn().mockResolvedValue(undefined) } as unknown as HTMLVideoElement;
}

const calidadEsperada = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
  focusMode: { ideal: 'continuous' }
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('iniciarCamara', () => {
  it('pide vídeo de alta calidad al detector nativo', async () => {
    const obtenerMedia = vi.fn().mockResolvedValue(streamDePrueba());
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: obtenerMedia } });
    vi.stubGlobal('BarcodeDetector', class {
      detect() { return new Promise<Array<{ rawValue: string }>>(() => undefined); }
    });

    const detener = await iniciarCamara(videoDePrueba(), () => undefined);

    expect(obtenerMedia).toHaveBeenCalledWith({ audio: false, video: calidadEsperada });
    detener();
  });

  it('pide la misma calidad al fallback ZXing', async () => {
    const video = videoDePrueba();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } });

    await iniciarCamara(video, () => undefined);

    expect(decodificarConRestricciones).toHaveBeenCalledWith(
      { audio: false, video: calidadEsperada }, video, expect.any(Function)
    );
  });
});
