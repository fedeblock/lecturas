type DetectorNativo = {
  detect(origen: unknown): Promise<Array<{ rawValue: string }>>;
};

type ConstructorDetectorNativo = new (opciones: { formats: string[] }) => DetectorNativo;

export type DetenerCamara = () => void;

async function iniciarDetectorNativo(video: HTMLVideoElement, alCodigo: (codigo: string) => void): Promise<DetenerCamara> {
  const Detector = (globalThis as typeof globalThis & { BarcodeDetector: ConstructorDetectorNativo }).BarcodeDetector;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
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
    video: { facingMode: { ideal: 'environment' } }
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
