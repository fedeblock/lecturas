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

/**
 * Cuántos píxeles de ancho necesita un EAN-13 para poder leerse.
 *
 * Medido barriendo el ancho del código sobre cuadros sintéticos, en Firefox 153
 * y en Chromium, con los mismos resultados: **119 px da 0 de 10 y 143 px da 8 de
 * 8**. Es un acantilado y no una pendiente, porque un EAN-13 son 95 barras y por
 * debajo de ~1,5 px por barra la información deja de estar en la imagen —ningún
 * decodificador la recupera, por bien iluminada que esté—. Con un desenfoque de
 * 1 px el piso sube a 190, y una cámara de verdad sostenida a mano nunca está
 * perfectamente nítida: por eso el número de acá es 190 y no 143.
 *
 * Medido sobre capturas reales del escáner, el encuadre natural —el libro dentro
 * del recuadro— deja el código en unos 92 px: 0,97 px por barra. De ahí que no
 * leyera nunca aunque la cámara «viera» el código.
 */
export const ANCHO_MINIMO_CODIGO = 190;

/**
 * El ancho que hay que ocupar EN PANTALLA, que no es el mismo que en el cuadro.
 *
 * El visor fuerza 4/3 y el vídeo va con `object-fit: cover`: la imagen se escala
 * hasta tapar la caja y lo que sobra se recorta, así que de un stream de 16:9 se
 * ve sólo la franja central. `cover` es exactamente el `max` de las dos escalas,
 * y una longitud del cuadro se ve multiplicada por ella.
 *
 * Se calcula en vivo en lugar de hornear una fracción porque la resolución la
 * negocia cada cámara: la misma instrucción vale 1/7 del visor a 1280x720 y casi
 * un cuarto a 640x480. Devuelve 0 mientras falte alguna medida —vídeo sin
 * metadatos todavía, o visor sin pintar—, que es la señal de «no dibujes nada».
 */
export function anchoGuiaEnPantalla(
  nativo: { ancho: number; alto: number },
  visor: { ancho: number; alto: number }
): number {
  if (!nativo.ancho || !nativo.alto || !visor.ancho || !visor.alto) return 0;
  const escala = Math.max(visor.ancho / nativo.ancho, visor.alto / nativo.alto);
  return ANCHO_MINIMO_CODIGO * escala;
}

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

/**
 * Cuántas veces por segundo se mira el vídeo, y con qué lectores.
 *
 * Los dos números salen de medir @zxing/browser 0.2.1 en Firefox 153 y Chromium
 * sobre cuadros de 1280x720 sintéticos, y los dos apuntan al mismo problema: el
 * repuesto muestreaba el mundo DOS veces por segundo.
 *
 * - `delayBetweenScanAttempts` viene en 500 ms por defecto. Medido: 11 intentos
 *   en 6 segundos. Un código de barras sostenido a mano pasa casi todo el tiempo
 *   movido o fuera de foco —con un desenfoque de 2 px no se lee NINGUNO, por
 *   grande que salga el código—, así que lo que decide si lee es cuántos cuadros
 *   se miran mientras hay uno nítido. A 50 ms son 89 en los mismos 6 segundos.
 *   No es un ajuste fino: es la diferencia entre pescar el cuadro bueno y no.
 *
 * - Sin restringir formatos, cada intento arma los siete lectores —QR, Aztec,
 *   Data Matrix, PDF417, MaxiCode…— sobre el cuadro entero: 25 ms contra 7,5 ms
 *   mirando sólo EAN/UPC. Esa rebaja de 3,3x es lo que hace pagable la cadencia
 *   de arriba, y deja al repuesto mirando exactamente los mismos formatos que el
 *   detector nativo.
 *
 * El lector es el de UNA dimensión, y las pistas van en el CONSTRUCTOR. Las dos
 * cosas por el mismo motivo. `BrowserMultiFormatReader` envuelve un
 * `MultiFormatReader` que, cada vez que un lector no encuentra nada, escribe
 * `MultiFormatReader: non-ReaderException` por consola —cree estar viendo un
 * error raro, cuando `NotFoundException` extiende `Exception` y no
 * `ReaderException`, así que su `instanceof` nunca acierta—. Medido: un aviso por
 * intento fallido, que a 20 intentos por segundo es una consola inservible. El
 * lector 1D no pasa por ese envoltorio: cero avisos, los mismos aciertos y 7,0 ms
 * en vez de 7,6. Y como arma su lista de lectores UNA vez, al construirse,
 * asignarle `possibleFormats` después no le saca ninguno de encima: con las
 * pistas puestas de entrada queda un solo lector, el de EAN/UPC.
 *
 * El bucle NO se muere, que era la otra sospecha: `NotFoundException` cae en la
 * rama de reintento de BrowserCodeReader en cada cuadro.
 */
const MILISEGUNDOS_ENTRE_INTENTOS = 50;

async function iniciarZXing(video: HTMLVideoElement, alCodigo: (codigo: string) => void): Promise<DetenerCamara> {
  const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library')
  ]);
  const pistas = new Map([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]]
  ]);
  const lector = new BrowserMultiFormatOneDReader(pistas, {
    delayBetweenScanAttempts: MILISEGUNDOS_ENTRE_INTENTOS
  });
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
