import { afterEach, describe, expect, it, vi } from 'vitest';

const decodificarConRestricciones = vi.fn();
let lectorCreado: {
  pistas?: Map<string, unknown>;
  opciones?: { delayBetweenScanAttempts?: number };
};

// Formatos y pistas son cadenas y no los números del enum real: lo que importa
// comprobar es CUÁLES se piden, y así se lee en la expectativa.
vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatOneDReader: class {
    decodeFromConstraints = decodificarConRestricciones;
    constructor(
      public pistas?: Map<string, unknown>,
      public opciones?: { delayBetweenScanAttempts?: number }
    ) {
      lectorCreado = this;
    }
  }
}));

vi.mock('@zxing/library', () => ({
  DecodeHintType: { POSSIBLE_FORMATS: 'POSSIBLE_FORMATS' },
  BarcodeFormat: { EAN_13: 'EAN_13', EAN_8: 'EAN_8', UPC_A: 'UPC_A', UPC_E: 'UPC_E' }
}));

import { iniciarCamara, anchoGuiaEnPantalla, ANCHO_MINIMO_CODIGO } from '../../src/lib/client/escaneo/camara';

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

  /*
    Las dos condiciones que hacen que el repuesto llegue a leer algo.

    @zxing/browser espera 500 ms entre intentos si no se le dice otra cosa —dos
    miradas por segundo a un código sostenido a mano, que casi siempre está
    movido— y prueba los siete lectores sobre el cuadro entero, a 25 ms por
    intento en vez de 7,5. Volver a cualquiera de los dos valores por defecto
    devuelve el escáner que no lee.
  */
  it('el fallback ZXing mira el vídeo muchas veces por segundo', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } });

    await iniciarCamara(videoDePrueba(), () => undefined);

    expect(lectorCreado.opciones?.delayBetweenScanAttempts).toBeLessThanOrEqual(100);
  });

  /*
    En el CONSTRUCTOR, que no es un detalle de estilo: el lector 1D arma su lista
    de lectores una sola vez, al nacer, y pedirle los formatos después lo dejaría
    probándolos todos igual.
  */
  it('el fallback ZXing nace buscando los mismos formatos que el detector nativo', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn() } });

    await iniciarCamara(videoDePrueba(), () => undefined);

    expect(lectorCreado.pistas?.get('POSSIBLE_FORMATS')).toEqual(['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E']);
  });
});

/*
  El visor mide 4/3 y el vídeo va con `object-fit: cover`. Un visor de 468x351
  con un stream de 16:9 es el caso real medido: la imagen se escala hasta tapar
  la caja —manda el ALTO— y los costados se recortan.
*/
describe('anchoGuiaEnPantalla', () => {
  const visor = { ancho: 468, alto: 351 };

  it('escala por el lado que tapa la caja, no por el que la deja corta', () => {
    const guia = anchoGuiaEnPantalla({ ancho: 1280, alto: 720 }, visor);

    // `cover` = el mayor de los dos factores: 351/720, no 468/1280.
    expect(guia).toBeCloseTo(ANCHO_MINIMO_CODIGO * (351 / 720), 3);
    expect(guia).not.toBeCloseTo(ANCHO_MINIMO_CODIGO * (468 / 1280), 3);
  });

  /*
    Lo que justifica calcularlo en vivo: con menos resolución el mismo código
    necesita ocupar MÁS pantalla, porque los 190 px se miden en el cuadro y no en
    el visor. Hornear una fracción daría una instrucción falsa en una de las dos.
  */
  it('pide un recuadro más grande cuanto peor es la cámara', () => {
    const buena = anchoGuiaEnPantalla({ ancho: 1280, alto: 720 }, visor);
    const pobre = anchoGuiaEnPantalla({ ancho: 640, alto: 480 }, visor);

    expect(pobre).toBeGreaterThan(buena);
  });

  it('no dibuja nada mientras falte una medida', () => {
    expect(anchoGuiaEnPantalla({ ancho: 0, alto: 0 }, visor)).toBe(0);
    expect(anchoGuiaEnPantalla({ ancho: 1280, alto: 720 }, { ancho: 0, alto: 0 })).toBe(0);
  });
});
