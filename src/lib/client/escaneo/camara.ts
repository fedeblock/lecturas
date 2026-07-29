type DetectorNativo = {
  detect(origen: unknown): Promise<Array<{ rawValue: string }>>;
};

type ConstructorDetectorNativo = new (opciones: { formats: string[] }) => DetectorNativo;

export type DetenerCamara = () => void;

type RestriccionesVideoEscaneo = MediaTrackConstraints & {
  // Todavía no figura en el DOM lib de TypeScript usado por el proyecto,
  // aunque sí es una restricción opcional de captura de imagen.
  focusMode?: { ideal: 'continuous' };
};

// Son preferencias, no requisitos: en un teléfono o webcam que no alcance
// esta calidad el navegador conserva una configuración disponible en vez de
// rechazar el permiso. El enfoque continuo ayuda con códigos sostenidos cerca
// de la lente y el mismo perfil se usa con ambos detectores.
const videoDeEscaneo: RestriccionesVideoEscaneo = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
  focusMode: { ideal: 'continuous' }
};

async function iniciarDetectorNativo(video: HTMLVideoElement, alCodigo: (codigo: string) => void): Promise<DetenerCamara> {
  const Detector = (globalThis as typeof globalThis & { BarcodeDetector: ConstructorDetectorNativo }).BarcodeDetector;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: videoDeEscaneo });
  video.srcObject = stream;
  await video.play();

  const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
  let detenido = false;
  const detener = () => {
    detenido = true;
    stream.getTracks().forEach((pista) => pista.stop());
    video.srcObject = null;
  };
  const leer = async () => {
    if (detenido) return;
    try {
      const [encontrado] = await detector.detect(video);
      if (encontrado?.rawValue) {
        detener();
        alCodigo(encontrado.rawValue);
        return;
      }
    } catch {
      // El siguiente cuadro suele resolver un vídeo todavía sin foco.
    }
    requestAnimationFrame(() => void leer());
  };
  void leer();
  return detener;
}

async function iniciarZXing(video: HTMLVideoElement, alCodigo: (codigo: string) => void): Promise<DetenerCamara> {
  const { BrowserMultiFormatReader } = await import('@zxing/browser');
  const lector = new BrowserMultiFormatReader();
  let controles: { stop(): void } | null = null;
  let leido = false;
  const detener = () => controles?.stop();
  const controlesLector = await lector.decodeFromConstraints({
    audio: false,
    video: videoDeEscaneo
  }, video, (resultado) => {
    if (!resultado || leido) return;
    leido = true;
    detener();
    alCodigo(resultado.getText());
  });
  controles = controlesLector;
  if (leido) detener();
  return detener;
}

/** Abre la cámara y entrega el primer código lineal leído, sin conocer ISBN ni red. */
export function iniciarCamara(video: HTMLVideoElement, alCodigo: (codigo: string) => void): Promise<DetenerCamara> {
  return 'BarcodeDetector' in globalThis ? iniciarDetectorNativo(video, alCodigo) : iniciarZXing(video, alCodigo);
}
