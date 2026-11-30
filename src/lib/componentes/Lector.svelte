<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { m } from '$lib/paraglide/messages.js';
  import { enhance } from '$app/forms';
  import { formatearTamano } from '$lib/tamano';
  import RielLector from '$lib/componentes/RielLector.svelte';
  import Icono from '$lib/componentes/Icono.svelte';
  import {
    aplanarIndice, indiceUtil, derivarIndiceDelSpine, rotuloDesdeDocumento,
    type ItemIndice, type NodoToc
  } from '$lib/lector/indice';
  // Estático y no dinámico como `overlayer.js`: hace falta en cada `relocate`,
  // o sea en cada página, y `view.js` ya lo carga igual — no suma nada al peso.
  import * as CFI from '$lib/vendor/foliate-js/epubcfi.js';
  import {
    citar, cortar, citaConProcedencia, LARGO_CITA, LARGO_PAGINA
  } from '$lib/lector/extracto';

  /**
   * El lector de libros, dentro de su propia pantalla.
   *
   * Es un componente y no el `+page.svelte` entero por un motivo concreto:
   * SvelteKit reutiliza la instancia de una página cuando solo cambia un
   * parámetro de la ruta, así que ir de `/leer/12` a `/leer/13` no volvería a
   * correr `onMount` y se seguiría viendo el libro anterior. La página lo
   * monta dentro de un `{#key}`, y así cada libro empieza de cero.
   */
  type Marca = {
    id: number;
    tipo: 'marcapagina' | 'subrayado' | 'nota';
    cfi: string;
    fraccion: number;
    extracto: string | null;
    texto: string | null;
    /** De qué capítulo salió. Puede faltar en las marcas de antes de tenerlo. */
    capitulo: string | null;
    /** El arranque de la página, solo en los marcapáginas. */
    extractoPagina: string | null;
  };

  type Libro = {
    ejemplarId: number;
    obraId: number;
    titulo: string;
    autores: string | null;
    formatoUrl: string;
    bytes: number | null;
    posicion: { cfi: string; fraccion: number } | null;
    marcas: Marca[];
    estadoLectura: 'pendiente' | 'leyendo' | 'terminado' | 'abandonado' | null;
    /** Se llegó desde el marcador de una tarjeta: abrir el riel en Marcas. */
    verMarcas: boolean;
  };

  let { libro }: { libro: Libro } = $props();

  /** `<foliate-view>`, tipado con lo poco que esta pantalla le pide. */
  type VistaFoliate = HTMLElement & {
    open(fichero: File): Promise<void>;
    init(opciones: { lastLocation?: string | null }): Promise<void>;
    next(): Promise<void>;
    prev(): Promise<void>;
    goTo(destino: unknown): Promise<unknown>;
    goToFraction(fraccion: number): Promise<void>;
    goToTextStart(): Promise<unknown>;
    close?(): void;
    /**
     * El historial PROPIO de foliate, que no es el del navegador: apila cada
     * salto interno —una nota al pie, una entrada del índice— para poder
     * deshacerlo sin salir de la pantalla.
     */
    history: EventTarget & { back(): void; readonly canGoBack: boolean };
    search(opciones: {
      query: string;
      draw?: unknown;
      drawOptions?: Record<string, unknown>;
    }): AsyncGenerator<ResultadoCrudo | 'done'>;
    clearSearch(): void;
    getCFI(index: number, range: Range): string;
    addAnnotation(anotacion: { value: string }, borrar?: boolean): Promise<unknown>;
    deleteAnnotation(anotacion: { value: string }): Promise<unknown>;
    renderer: {
      setAttribute(nombre: string, valor: string): void;
      removeAttribute?(nombre: string): void;
      setStyles?(css: string): void;
      destroy?(): void;
      addEventListener?(tipo: string, oyente: () => void): void;
      removeEventListener?(tipo: string, oyente: () => void): void;
      /** Alto total de la sección montada, y dónde termina lo que se ve. */
      readonly viewSize?: number;
      readonly end?: number;
    };
    book?: {
      toc?: NodoToc[];
      /** Los puntos de referencia del EPUB. Muchos libres no los traen. */
      landmarks?: { type?: string | string[]; href?: string }[];
      sections?: {
        id?: string | null;
        href?: string | null;
        createDocument?: () => Promise<Document>;
      }[];
    };
  };

  type Relocate = CustomEvent<{
    fraction?: number;
    cfi?: string;
    tocItem?: { label?: string } | null;
    /** Qué sección del spine se está viendo. Lo calcula `progress.js`. */
    section?: { current?: number; total?: number };
    /**
     * El rango de lo que se VE. `view.js:338` lo pasa tal cual: es el mismo con
     * el que arma el CFI de la página. Es un rango VIVO del documento del libro,
     * así que se lee en el acto y no se guarda — ver `textoPagina`.
     */
    range?: Range;
  }>;

  /** foliate emite este con `{ doc, index }` cada vez que renderiza una sección. */
  type CargaSeccion = CustomEvent<{ doc: Document; index: number }>;

  /**
   * Lo que `view.search()` va soltando: un grupo por sección del libro, con el
   * rótulo del índice y las coincidencias dentro. `excerpt` ya viene partido en
   * tres por `search.js`, que es lo que permite resaltar solo lo que casó sin
   * volver a buscar en el texto.
   */
  type ResultadoCrudo = {
    label?: string;
    subitems?: { cfi: string; excerpt: { pre: string; match: string; post: string } }[];
  };
  type GrupoResultados = {
    rotulo: string;
    items: { cfi: string; pre: string; match: string; post: string }[];
  };

  /**
   * `addAnnotation` no dibuja: emite esto con un `draw(func, opts)` para que la
   * aplicación elija el trazo. Es la única forma de pintar una marca.
   */
  type DibujarMarca = CustomEvent<{
    draw: (func: unknown, opts?: Record<string, unknown>) => void;
    annotation: { value: string };
  }>;

  type MostrarMarca = CustomEvent<{ value: string }>;

  let contenedor: HTMLDivElement;
  let vista: VistaFoliate | null = null;
  let preferenciaOscura: MediaQueryList | null = null;

  let cargando = $state(true);
  let errorCarga = $state<string | null>(null);
  // El índice de foliate es un ÁRBOL, no una lista. Aplanarlo vive en
  // `$lib/lector/indice.ts`, con sus pruebas: es lógica pura, y es la que
  // estaba mal.
  let indice = $state<ItemIndice[]>([]);
  /** El índice no lo trae el EPUB: se dedujo de sus secciones. El panel lo dice. */
  let indiceDerivado = $state(false);
  /** En qué sección del spine estamos. Es la llave al índice derivado. */
  let seccionActual = $state(-1);

  // El riel arranca cerrado: el lector se fue a pantalla completa por algo. La
  // preferencia se recuerda en el navegador, como el tamaño de letra.
  const CLAVE_RIEL = 'lecturas:riel-lector';
  let rielAbierto = $state(false);
  // La solapa vive acá y no en `RielLector` porque el riel se monta dentro de
  // un `{#if}` y se destruye al cerrarlo. Su valor inicial sí lo decide la
  // llegada: quien tocó «3 marcas» en una tarjeta quiere verlas.
  //
  // `untrack` porque es el valor INICIAL y nada más: a partir de ahí la solapa
  // la elige quien lee, y que la llegada se la moviera después sería peor que
  // no ofrecerla.
  let solapa = $state<'indice' | 'marcas'>(
    untrack(() => (libro.verMarcas ? 'marcas' : 'indice'))
  );

  /**
   * Si la barra y el pie están a la vista.
   *
   * Arrancan visibles y se van solos a los pocos segundos: la pantalla es un
   * libro, no un panel de control con un libro adentro. Vuelven al tocar el
   * centro del texto, con Escape, o al abrir cualquier panel.
   */
  let cromo = $state(true);
  let relojCromo: ReturnType<typeof setTimeout> | null = null;
  const ESPERA_CROMO = 4200;

  /** El panel de ajustes de lectura, detrás de «Aa». */
  let ajustesAbiertos = $state(false);

  /*
    Los cinco ajustes de lectura. Todos al navegador, como la escala: son
    preferencias de este rato, no datos del catálogo — nadie quiere que su
    elección de dos columnas viaje al servidor y aparezca en el teléfono.
  */
  const CLAVE_AJUSTES = 'lecturas:ajustes-lector';
  type TemaLibro = 'sistema' | 'dia' | 'sepia' | 'noche';
  type Tipografia = 'libro' | 'serif' | 'sans';
  let columnas = $state<1 | 2>(2);
  let modo = $state<'paginado' | 'continuo'>('paginado');
  let tipografia = $state<Tipografia>('libro');
  let temaLibro = $state<TemaLibro>('sistema');

  function guardarAjustes() {
    try {
      localStorage.setItem(
        CLAVE_AJUSTES,
        JSON.stringify({ escala, columnas, modo, tipografia, temaLibro })
      );
    } catch {
      // Modo privado con el almacenamiento lleno: la sesión sigue, sin recordar.
    }
  }

  /**
   * Lo guardado bajo `clave`, o bajo la misma terminación con otro prefijo: las
   * claves cambiaron de nombre y nadie tiene que perder sus ajustes por eso.
   */
  function guardado(clave: string): string | null {
    const actual = localStorage.getItem(clave);
    if (actual !== null) return actual;
    const fin = clave.slice(clave.indexOf(':'));
    const anterior = Object.keys(localStorage).find((k) => k.endsWith(fin));
    return anterior ? localStorage.getItem(anterior) : null;
  }

  function cargarAjustes() {
    try {
      const crudo = guardado(CLAVE_AJUSTES);
      if (!crudo) return;
      const a = JSON.parse(crudo) as Record<string, unknown>;
      if (typeof a.escala === 'number' && a.escala >= MIN && a.escala <= MAX) escala = a.escala;
      if (a.columnas === 1 || a.columnas === 2) columnas = a.columnas;
      if (a.modo === 'paginado' || a.modo === 'continuo') modo = a.modo;
      if (a.tipografia === 'libro' || a.tipografia === 'serif' || a.tipografia === 'sans') {
        tipografia = a.tipografia;
      }
      if (a.temaLibro === 'sistema' || a.temaLibro === 'dia' || a.temaLibro === 'sepia'
        || a.temaLibro === 'noche') temaLibro = a.temaLibro;
    } catch {
      // Un JSON corrupto no puede impedir abrir un libro.
    }
  }

  /**
   * En continuo, llegar al final del capítulo trae el siguiente.
   *
   * foliate monta UNA sección por vez: en «Continuo» se desplaza dentro del
   * capítulo y al llegar abajo se acaba, que es justo lo que el modo promete que
   * no pasa. `next()` sí cruza la frontera —`#scrollNext` devuelve `true` cuando
   * ya no queda dónde desplazarse y `#turnPage` salta a la sección de al lado—,
   * pero nadie lo llamaba al desplazarse con la rueda: sólo con la flecha o
   * tocando el tercio derecho.
   *
   * Va sobre el evento `scroll` del propio renderer, que sólo existe si hay algo
   * que desplazar: un capítulo que entra entero en pantalla no lo dispara, y así
   * un libro de secciones cortas no se encadena solo hasta el final.
   */
  function alDesplazarElLibro() {
    if (modo !== 'continuo' || !vista) return;
    const { viewSize, end } = vista.renderer;
    if (typeof viewSize !== 'number' || typeof end !== 'number') return;
    // El mismo margen de 2px que usa el paginador para decidir que ya no queda
    // nada por desplazar.
    if (viewSize - end <= 2) vista.next();
  }

  /**
   * El ancho de una columna de texto, EN PÍXELES.
   *
   * `--ancho-lectura` son 38rem, pero acá no se puede mandar «38rem»: el
   * paginador hace `parseFloat` sobre el valor (`paginator.js:692`), así que
   * «38rem» le llega como el número 38.
   *
   * En paginado el estropicio no se ve —el divisor satura en el número de
   * columnas, así que el ancho sale de dividir la pantalla— pero en CONTINUO el
   * valor se usa tal cual como `max-width` del cuerpo: el libro quedaba en una
   * columna de 38 píxeles, una letra por renglón. Su propio valor por defecto es
   * `720px`, en píxeles y por lo mismo.
   */
  function anchoDeColumna(): string {
    const raiz = getComputedStyle(document.documentElement);
    const rem = parseFloat(raiz.fontSize) || 16;
    const anchos = parseFloat(raiz.getPropertyValue('--ancho-lectura')) || 38;
    return `${Math.round(anchos * rem)}px`;
  }

  /** Aplica columnas y modo al paginador, y el resto por hoja de estilos. */
  function aplicarAjustes() {
    if (!vista) return;
    // `max-column-count` es el defecto n.º 1 del monitor ancho: por defecto
    // salen dos columnas de ~700px, o sea unos 110 caracteres por renglón, el
    // doble de lo que el sistema fija para prosa.
    vista.renderer.setAttribute('max-column-count', String(columnas));
    vista.renderer.setAttribute('flow', modo === 'continuo' ? 'scrolled' : 'paginated');

    // La página cambiaba de golpe y no había forma de saber si el gesto había
    // funcionado. `animated` es un atributo del paginador que ya estaba
    // compilado y sin usar. Se respeta a quien pidió menos movimiento: para
    // quien marca esa preferencia, una transición no es retroalimentación.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      vista.renderer.removeAttribute?.('animated');
    } else {
      vista.renderer.setAttribute('animated', '');
    }
    aplicarEstilos();
    guardarAjustes();
  }

  /**
   * Un aviso que se va solo.
   *
   * Reemplaza al sello permanente de «Leyendo»: lo que hay que decir es que la
   * acción se guardó, y eso se dice una vez y se va. Un sello inerte para
   * siempre ocupa sitio sin responder nada.
   */
  let aviso = $state<string | null>(null);
  let relojAviso: ReturnType<typeof setTimeout> | null = null;
  function avisar(texto: string) {
    aviso = texto;
    if (relojAviso) clearTimeout(relojAviso);
    if (relojError) clearTimeout(relojError);
    relojAviso = setTimeout(() => (aviso = null), 3000);
  }

  /**
   * «3 de 11 del capítulo», o null si el paginador todavía no lo sabe.
   *
   * `pages` cuenta una página de relleno a cada extremo —se ve en `atStart`,
   * que compara contra `page <= 1`—, así que el total real son dos menos. Si el
   * número no da un rango con sentido se devuelve null en vez de enseñar
   * «0 de -1».
   */
  let paginaDelCapitulo = $state<string | null>(null);
  function medirPaginaDelCapitulo() {
    const r = vista?.renderer as { page?: number; pages?: number } | undefined;
    const pag = r?.page;
    const total = typeof r?.pages === 'number' ? r.pages - 2 : NaN;
    if (typeof pag !== 'number' || !Number.isFinite(total) || total < 1 || pag < 1 || pag > total) {
      paginaDelCapitulo = null;
      return;
    }
    paginaDelCapitulo = `${pag} de ${total} del capítulo`;
  }

  /**
   * Pone los rótulos de verdad en el índice derivado, en segundo plano.
   *
   * Sin esto el panel abre con los nombres de los ficheros —«Index split 000»—
   * y sólo mejoran las secciones que se visitan. Con esto quedan bien de
   * entrada, que es lo que uno espera de un índice.
   *
   * Se hace DESPUÉS de que el libro esté abierto y cediendo el control entre
   * secciones, porque hay libros de 267 en esta biblioteca: hacerlo antes de la
   * primera página sería parsear el libro entero para decorar un panel que
   * quizá nadie abra. `createDocument()` sólo descomprime y parsea —no carga
   * recursos ni crea blobs (`epub.js:1039`)—, así que no hay nada que liberar.
   *
   * Los rótulos se escriben de a tandas y no uno por uno: 267 asignaciones
   * sueltas son 267 renderizados del riel.
   */
  let resolviendoRotulos = false;
  async function resolverRotulosDerivados() {
    if (resolviendoRotulos || !indiceDerivado) return;
    resolviendoRotulos = true;

    const secciones = vista?.book?.sections ?? [];
    let pendientes: { i: number; label: string }[] = [];

    const volcar = () => {
      if (!pendientes.length) return;
      const porIndice = new Map(pendientes.map((p) => [p.i, p.label]));
      indice = indice.map((it, i) => (porIndice.has(i) ? { ...it, label: porIndice.get(i)! } : it));
      pendientes = [];
    };

    for (const [i, sec] of secciones.entries()) {
      // El componente se fue —otro libro, o se salió del lector— y seguir
      // parseando sería trabajo tirado sobre un estado que ya no se pinta.
      if (!vista || !indiceDerivado) break;
      if (!indice[i] || typeof sec?.createDocument !== 'function') continue;
      try {
        const doc = await sec.createDocument();
        const rotulo = rotuloDesdeDocumento(doc);
        if (rotulo && rotulo !== indice[i].label) pendientes.push({ i, label: rotulo });
      } catch {
        // Una sección que no parsea se queda con el nombre de su fichero.
      }
      if (pendientes.length >= 8) volcar();
      // Ceder: el lector tiene que seguir respondiendo mientras esto corre.
      await new Promise((r) => setTimeout(r, 0));
    }
    volcar();
    resolviendoRotulos = false;
  }

  // --- La raya de progreso, que es el mapa del libro --------------------

  let rayaProgreso = $state<HTMLElement | null>(null);
  /**
   * El porcentaje que se está arrastrando, o null si nadie arrastra.
   *
   * Se pinta ÉSTE mientras dura el gesto y no `porcentaje`: el salto real ocurre
   * al soltar, así que sin esto la raya no se movería bajo el dedo y parecería
   * rota.
   */
  let arrastrando = $state<number | null>(null);

  function fraccionDelEvento(e: PointerEvent): number {
    if (!rayaProgreso) return 0;
    const caja = rayaProgreso.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - caja.left) / caja.width));
  }

  function empezarArrastre(e: PointerEvent) {
    if (!cromo) return;
    quieto();
    // Captura: si el dedo se sale de los 44px de la raya —que es lo normal en un
    // arrastre— los eventos siguen llegando acá.
    rayaProgreso?.setPointerCapture(e.pointerId);
    arrastrando = Math.round(fraccionDelEvento(e) * 100);
  }

  function moverArrastre(e: PointerEvent) {
    if (arrastrando === null) return;
    arrastrando = Math.round(fraccionDelEvento(e) * 100);
  }

  function soltarArrastre(e: PointerEvent) {
    if (arrastrando === null) return;
    const destino = fraccionDelEvento(e);
    arrastrando = null;
    rayaProgreso?.releasePointerCapture?.(e.pointerId);
    // El salto va al SOLTAR y no en cada movimiento: repaginar el iframe en cada
    // píxel del arrastre sería inusable.
    vista?.goToFraction(destino);
  }

  /** Las flechas mueven de a un punto; con Shift, de a diez. */
  function alTecladoEnRaya(e: KeyboardEvent) {
    const paso = e.shiftKey ? 10 : 1;
    let destino: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') destino = porcentaje + paso;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') destino = porcentaje - paso;
    if (e.key === 'Home') destino = 0;
    if (e.key === 'End') destino = 100;
    if (destino === null) return;
    // Se le quita el evento a `alTeclado`, que si no pasaría página además.
    e.preventDefault();
    e.stopPropagation();
    vista?.goToFraction(Math.max(0, Math.min(100, destino)) / 100);
  }

  /**
   * Salta al cuerpo del libro, saltándose cubierta, créditos e índice.
   *
   * `goToTextStart()` de foliate sirve SÓLO si el EPUB declara landmarks: sin
   * ellos cae a `sections.findIndex(s => s.linear !== 'no')` (`view.js:314`),
   * que es la primera sección lineal — o sea la propia cubierta. Comprobado: el
   * botón no movía el libro ni un punto.
   *
   * Así que cuando no hay landmark de cuerpo se avanza a la sección siguiente,
   * que es lo que uno hace con una tapa.
   */
  function empezarALeer() {
    quieto();
    const conCuerpo = vista?.book?.landmarks?.some(
      (s) => typeof s?.type === 'string' && (s.type.includes('bodymatter') || s.type.includes('text'))
    );
    if (conCuerpo) vista?.goToTextStart();
    else vista?.next();
  }

  function alternarAjustes() {
    traerCromo();
    ajustesAbiertos = !ajustesAbiertos;
  }

  /*
    Pantalla completa, y sólo en el escritorio.

    En un ordenador el navegador se queda con una barra de direcciones, una de
    pestañas y a veces marcadores: cien píxeles de cromo ajeno sobre una pantalla
    que se fue a pantalla completa por algo. En un teléfono no hay nada que
    ganar —la barra del navegador ya se esconde sola al desplazar— y el gesto de
    salir es distinto en cada uno, así que el control no se dibuja por debajo de
    60rem.

    `enPantallaCompleta` sale del EVENTO y no de haber pulsado el botón: se sale
    también con Escape o con F11, y un botón que dijera «salir» sobre una ventana
    normal sería mentira.
  */
  let enPantallaCompleta = $state(false);
  const hayPantallaCompleta =
    typeof document !== 'undefined' && Boolean(document.documentElement.requestFullscreen);

  function alCambiarPantallaCompleta() {
    enPantallaCompleta = Boolean(document.fullscreenElement);
  }

  async function alternarPantallaCompleta() {
    quieto();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // El navegador puede negarse —un permiso, un gesto que no cuenta como
      // tal— y quedarse en ventana no rompe nada de lo que se estaba haciendo.
    }
  }

  // Si hay a dónde volver tras un salto interno. Sale del historial de foliate,
  // que avisa por `index-change` — así el botón aparece y desaparece solo, sin
  // que haya que preguntárselo en cada `relocate`.
  let puedeVolver = $state(false);

  // --- Búsqueda dentro del libro ------------------------------------------
  let consulta = $state('');
  let resultados = $state<GrupoResultados[]>([]);
  let buscando = $state(false);
  let buscado = $state(false);
  // Cada búsqueda lleva su número. Si empieza otra mientras la anterior sigue
  // recorriendo secciones —y recorrer un libro entero tarda—, la vieja se da
  // cuenta de que ya no es la vigente y deja de escribir resultados.
  let generacionBusqueda = 0;

  let marcas = $state<Marca[]>(untrack(() => libro.marcas));
  /** `abajo`: la acción va DEBAJO del rango, porque el rango está arriba. */
  let seleccion = $state<
    { cfi: string; extracto: string; x: number; y: number; abajo: boolean } | null
  >(null);
  let escribiendoNota = $state(false);
  let textoNota = $state('');
  /**
   * El error de una operación de marca.
   *
   * Se va solo a los pocos segundos, como el aviso: era un cartel flotante sin
   * cierre que se ponía y se quedaba hasta la próxima operación, tapando texto
   * indefinidamente por un fallo de hace un minuto.
   */
  let errorMarca = $state<string | null>(null);
  let relojError: ReturnType<typeof setTimeout> | null = null;
  function fallar(texto: string) {
    errorMarca = texto;
    if (relojError) clearTimeout(relojError);
    relojError = setTimeout(() => (errorMarca = null), 5000);
  }

  // `untrack` porque son el valor INICIAL a propósito: a partir del montaje los
  // mueve el lector, no el servidor. Sin él, Svelte avisa —con razón— de que
  // leer un `$props()` dentro de un `$state()` suele ser un error.
  /**
   * El CFI de rango de la página que se ve, y el marcapáginas que cae en ella.
   *
   * `marcapagina` era el ÚNICO tipo de marca que no se dibujaba nunca: los
   * subrayados y las notas van por `addAnnotation`, y los tres bucles que la
   * llaman lo saltan a propósito. Existía sólo en la lista del riel, así que
   * había que abrirla para saber si esta página estaba marcada.
   *
   * Derivado y no imperativo para que se recalcule también cuando cambia
   * `marcas` — al poner o quitar uno sin pasar de página.
   */
  /** El fondo resuelto del cuerpo del libro, para que la zona lo acompañe. */
  let papelDelLibro = $state<string | null>(null);

  let cfiPagina = $state<string | null>(null);
  /**
   * Las primeras palabras de lo que se ve, ya recortadas.
   *
   * Es lo que vuelve reconocible a un marcapáginas: «MARCA · 2 %» es una entrada
   * de registro, y dentro de un mes nadie recuerda un libro por su fracción.
   *
   * Se lee y se recorta AQUÍ, en el `relocate`, y no al apretar «Marcar». El
   * `range` es un rango vivo del documento del libro: para cuando alguien toque
   * el botón, la sección puede haberse vuelto a renderizar y un rango huérfano
   * devuelve la cadena vacía — un marcapáginas sin texto otra vez, y en
   * silencio.
   */
  let textoPagina: string | null = null;

  /**
   * El texto de un rango del libro, con los bloques separados.
   *
   * `range.toString()` concatena sin nada en medio, y un salto de bloque no es
   * un espacio: la primera página de un capítulo salía como
   * «Canto I · ProemioCuéntame, Musa…», con el encabezado pegado al párrafo.
   * Comprobado en pantalla, no deducido.
   *
   * Se clona el trozo y se le mete un espacio delante de cada bloque. `cortar`
   * colapsa después los espacios de más, así que sobrar no cuesta nada y faltar
   * sí. No se toca el documento del libro: `cloneContents` devuelve una copia
   * suelta.
   */
  const BLOQUES = 'p, div, h1, h2, h3, h4, h5, h6, li, blockquote, tr, td, th, br, section, article';
  function textoDelRango(rango: Range): string {
    const trozo = rango.cloneContents();
    for (const bloque of trozo.querySelectorAll(BLOQUES)) bloque.before(' ');
    return trozo.textContent ?? '';
  }
  const marcapaginaAqui = $derived.by(() => {
    if (!cfiPagina) return null;
    const inicio = CFI.collapse(cfiPagina);
    const fin = CFI.collapse(cfiPagina, true);
    return (
      marcas.find(
        (x) =>
          x.tipo === 'marcapagina' &&
          CFI.compare(inicio, x.cfi) <= 0 &&
          CFI.compare(x.cfi, fin) <= 0
      ) ?? null
    );
  });

  let porcentaje = $state(untrack(() => libro.posicion?.fraccion ?? 0));
  let leyendo = $state(untrack(() => libro.estadoLectura === 'leyendo'));
  let capitulo = $state<string | null>(null);

  /**
   * Si lo que se ve es la cubierta y todavía no se empezó a leer.
   *
   * Al 0% se veía la tapa chica arrimada a la izquierda con dos tercios de
   * fondo al lado, y en los libros cuya primera sección es su propia tabla de
   * contenidos, ocho enlaces arriba a la izquierda. Lo único que se quiere
   * hacer ahí es entrar.
   */
  const enLaCubierta = $derived(porcentaje === 0 && seccionActual <= 0);


  // Si el libro está terminado o abandonado, el botón no marca: relee. También
  // es el valor inicial —una vez que se aprieta, la pantalla ya dice «Leyendo».
  const cerrada = untrack(
    () => libro.estadoLectura === 'terminado' || libro.estadoLectura === 'abandonado'
  );

  // El tamaño del cuerpo del libro. Vive en el navegador y no en la base: es
  // una preferencia de lectura de este rato, no un dato del catálogo.
  let escala = $state(100);
  const PASO = 10;
  const MIN = 70;
  const MAX = 180;

  const tamano = $derived(formatearTamano(libro.bytes));
  // Los 27 ficheros de más de 10 MB de la biblioteca, y el de 240. Bajarlos
  // enteros en un teléfono va mal, y conviene decirlo antes y no a mitad.
  const esPesado = $derived((libro.bytes ?? 0) > 25 * 1024 * 1024);

  // --- Guardado de la posición -------------------------------------------
  //
  // Dos disparos, y hacen falta los dos: el debounce cubre la lectura normal
  // —pasar páginas emite `relocate` en cada página y no hay que escribir una
  // vez por página— y `pagehide` cubre lo único que el debounce no puede, que
  // es cerrar la pestaña antes de que venza.
  const ESPERA = 2000;
  let temporizador: ReturnType<typeof setTimeout> | null = null;
  let pendiente: { cfi: string; fraccion: number } | null = null;

  /**
   * Dónde está el libro AHORA. No es lo mismo que `pendiente`, y confundirlas
   * era un defecto real: `pendiente` significa «esto todavía no se escribió en
   * el servidor» y `guardar()` la pone en null en cuanto vence el debounce, así
   * que solo tiene valor durante dos segundos después de pasar página.
   *
   * «Marcar» leía de ahí, con `libro.posicion` de respaldo — la posición con la
   * que se abrió la pantalla, que nunca se actualiza. El resultado eran dos
   * cosas malas: en un libro sin posición guardada, decir «no sé dónde estás»
   * a alguien que lleva diez minutos leyendo; y en uno con posición guardada,
   * crear el marcapáginas en el punto de CARGA mientras se le escribía el
   * porcentaje ACTUAL. La fila quedaba incoherente: el riel decía 64 % y al
   * tocarla saltaba al 3 %.
   *
   * Esta se actualiza en cada `relocate` y no se limpia nunca.
   */
  let posicionActual: { cfi: string; fraccion: number } | null = untrack(() =>
    libro.posicion ? { ...libro.posicion } : null
  );

  const urlPosicion = $derived(`/leer/${libro.ejemplarId}/posicion`);

  function programarGuardado(posicion: { cfi: string; fraccion: number }) {
    pendiente = posicion;
    if (temporizador) clearTimeout(temporizador);
    temporizador = setTimeout(guardar, ESPERA);
  }

  async function guardar() {
    if (!pendiente) return;
    const cuerpo = JSON.stringify(pendiente);
    pendiente = null;
    try {
      await fetch(urlPosicion, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: cuerpo
      });
    } catch {
      // Perder una posición no justifica interrumpir a quien está leyendo. El
      // próximo `relocate` vuelve a intentarlo, y `pagehide` es la red.
    }
  }

  function guardarAlSalir() {
    if (!pendiente) return;
    // `sendBeacon` no admite cabeceras, así que el tipo viaja en el Blob. Es
    // lo único que sobrevive al cierre de la pestaña.
    navigator.sendBeacon(
      urlPosicion,
      new Blob([JSON.stringify(pendiente)], { type: 'application/json' })
    );
    pendiente = null;
  }

  // --- Arranque -----------------------------------------------------------

  onMount(async () => {
    try {
      // Import dinámico y no estático: `view.js` hace `customElements.define`
      // al cargarse, y eso solo existe en el navegador.
      await import('$lib/vendor/foliate-js/view.js');

      const respuesta = await fetch(`/ebook/${libro.ejemplarId}/${libro.formatoUrl}`);
      if (!respuesta.ok) throw new Error(m.lector_error_servidor({ estado: respuesta.status }));

      const blob = await respuesta.blob();
      // El nombre y el tipo importan: `makeBook` reconoce EPUB y MOBI por sus
      // bytes iniciales, pero FB2 solo por la extensión o el MIME.
      const fichero = new File([blob], `libro.${libro.formatoUrl}`, {
        type: respuesta.headers.get('content-type') ?? ''
      });

      // Antes de crear la vista: la escala guardada tiene que estar puesta
      // cuando se apliquen los estilos por primera vez.
      cargarAjustes();

      vista = document.createElement('foliate-view') as VistaFoliate;
      vista.addEventListener('relocate', alMoverse as EventListener);
      // El historial de foliate avisa de cada salto y de cada vuelta atrás. Es
      // lo que enciende y apaga «Al texto» sin preguntar en cada `relocate`.
      vista.history.addEventListener('index-change', () => {
        puedeVolver = Boolean(vista?.history.canGoBack);
      });
      // Cada sección que se renderiza trae su documento: es el único sitio
      // donde engancharle un escucha de selección, porque foliate no emite
      // ningún evento propio para eso.
      vista.addEventListener('load', alCargarSeccion as EventListener);
      // `addAnnotation` no dibuja: pide el trazo por acá.
      vista.addEventListener('draw-annotation', alDibujarMarca as unknown as EventListener);
      // Tocar un subrayado ya dibujado.
      vista.addEventListener('show-annotation', alTocarMarca as EventListener);
      // Cada overlayer nuevo empieza vacío: hay que volver a poner las marcas
      // de esa sección o desaparecen al salir del capítulo y volver.
      vista.addEventListener('create-overlay', redibujarMarcas as EventListener);
      contenedor.append(vista);

      await vista.open(fichero);
      vista.renderer.setAttribute('max-inline-size', anchoDeColumna());
      /*
        `gap` es un PORCENTAJE, y el `%` no es opcional.

        El paginador lo usa en dos sitios con reglas distintas: en JavaScript le
        hace `parseFloat` y divide por 100 —ahí «6» y «6%» dan lo mismo—, pero en
        CSS lo mete tal cual en `--_half-gap: calc(var(--_gap) / 2)`, que es una
        MEDIDA de sus cinco columnas. Sin unidad queda `calc(6 / 2)`, que no es
        una medida, así que la declaración entera de `grid-template-columns` es
        inválida y la rejilla se cae a columnas implícitas.

        Se veía en continuo: el contenedor quedaba en 566px de los 1168 y el
        libro salía pegado a la izquierda con medio ancho vacío. En paginado no
        se notaba porque el ancho de columna se calcula aparte.
      */
      vista.renderer.setAttribute('gap', '6%');
      vista.renderer.setAttribute('margin', '48px');
      vista.renderer.addEventListener?.('scroll', alDesplazarElLibro);
      aplicarEstilos();

      // `lastLocation` acepta el CFI tal cual: es lo que devolvió `getCFI` la
      // última vez, y foliate lo resuelve solo, sea real (EPUB) o sintético
      // (MOBI, FB2).
      await vista.init({ lastLocation: libro.posicion?.cfi ?? null });

      /*
        El índice del EPUB si sirve; si no, uno derivado de sus secciones.

        Menos de dos entradas no es un índice: «Odisea» devuelve una sola
        —«Inicio»— y con eso el botón abre un panel inútil. Pasa a menudo, porque
        los libros de dominio público suelen venir sin `toc` de verdad. Y con
        `tocItem` nulo el pie se quedaba en «2%» sin decir el capítulo.

        Los rótulos derivados arrancan desde la ruta del fichero y se mejoran con
        el primer encabezado real de cada sección según se abren: cargar las
        treinta de golpe para ponerles título sería parsear el libro entero antes
        de la primera página.
      */
      const delToc = aplanarIndice(vista.book?.toc);
      if (indiceUtil(delToc)) {
        indice = delToc;
        indiceDerivado = false;
      } else {
        indice = derivarIndiceDelSpine(vista.book?.sections);
        indiceDerivado = indice.length > 0;
      }
      cargando = false;
      redibujarMarcas();

      // Llegar por el marcador de una tarjeta manda sobre la preferencia
      // guardada: quien tocó «3 marcas» quiere verlas, tuviera el riel abierto
      // o cerrado la última vez.
      rielAbierto = libro.verMarcas || guardado(CLAVE_RIEL) === 'abierto';

      // Con el tema en «sistema», el teléfono puede pasar a oscuro solo —de
      // noche es justo cuando pasa— y el libro tiene que seguirlo sin recargar.
      preferenciaOscura = window.matchMedia('(prefers-color-scheme: dark)');
      preferenciaOscura.addEventListener('change', aplicarEstilos);

      document.addEventListener('fullscreenchange', alCambiarPantallaCompleta);

      // El cromo se va solo. Se arma acá y no al declarar el estado porque
      // hasta que el libro no está abierto no hay nada que mirar: esconder los
      // controles sobre una pantalla en blanco sería esconderlo todo.
      // Columnas, modo, tipografía y tema del libro, ya con el libro abierto.
      aplicarAjustes();

      relojCromo = setTimeout(() => (cromo = false), ESPERA_CROMO);

      // Sin await: es trabajo de fondo y no debe retrasar la primera página.
      if (indiceDerivado) resolverRotulosDerivados();
    } catch (e) {
      errorCarga = e instanceof Error ? e.message : m.lector_error_abrir();
      cargando = false;
    }
  });

  onDestroy(() => {
    if (temporizador) clearTimeout(temporizador);
    if (relojAviso) clearTimeout(relojAviso);
    quieto();
    // En una navegación interna no hay `pagehide`: este es el cierre que evita
    // perder los últimos segundos de lectura.
    guardarAlSalir();
    preferenciaOscura?.removeEventListener('change', aplicarEstilos);
    document.removeEventListener('fullscreenchange', alCambiarPantallaCompleta);
    // Quitar el elemento del DOM no desarma el renderer: sus observers y su
    // iframe siguen vivos. Sin esto, ir de un libro a otro los va acumulando.
    vista?.close?.();
  });

  function alMoverse(evento: Relocate) {
    const { fraction, cfi, tocItem, section, range } = evento.detail;
    if (typeof section?.current === 'number') seccionActual = section.current;
    // Lo que se ve, recortado en el acto: ver el docblock de `textoPagina`. El
    // `?.` no es adorno — `relocate` también se emite sin rango, y en modo
    // continuo el rango puede quedar vacío entre secciones.
    const visible = range && textoDelRango(range).trim();
    if (visible) textoPagina = cortar(visible, LARGO_PAGINA);
    // `fraction` es del LIBRO ENTERO, no de la sección: lo calcula
    // SectionProgress pesando cada sección por su tamaño.
    if (typeof fraction === 'number') porcentaje = Math.round(fraction * 100);
    // Se limpia cuando no hay: antes solo se asignaba si venía un rótulo, así
    // que al saltar a un sitio sin entrada en el índice quedaba en el pie el
    // nombre del capítulo ANTERIOR. Decir mal en qué capítulo estás es peor
    // que no decir nada.
    // Con `tocItem` nulo —un EPUB sin `toc`— el capítulo salía en null y el pie
    // se reducía a «2%». El índice derivado tiene el rótulo de la sección.
    capitulo = tocItem?.label ?? indice[seccionActual]?.label ?? null;
    // El paginador ya recolocó cuando emite `relocate`, así que es el momento
    // en que `page`/`pages` valen algo.
    medirPaginaDelCapitulo();
    if (cfi) {
      posicionActual = { cfi, fraccion: porcentaje };
      // El CFI de `relocate` es de RANGO: `getCFI(index, range)` lo arma con el
      // rango de lo que se ve (`view.js:435`). Guardarlo es lo que permite
      // saber qué marcas caen en esta página y no en otra.
      cfiPagina = cfi;
      programarGuardado(posicionActual);
    }
  }

  /**
   * Deshace el último salto interno: una nota al pie, un enlace del texto, una
   * entrada del índice.
   *
   * Es el historial de foliate y NO el del navegador: seguir una nota no cambia
   * la URL, así que el botón «atrás» del navegador se saldría del lector
   * entero. Hasta ahora, tras una nota al pie no había forma de volver salvo
   * buscar a ojo por dónde ibas.
   */
  function volverAlTexto() {
    vista?.history.back();
  }

  // --- El cromo y las zonas de toque --------------------------------------

  /**
   * Pasar de página tocando: tercio izquierdo atrás, derecho adelante, centro
   * trae o esconde el cromo.
   *
   * El handler va sobre el CONTENEDOR y no sobre botones superpuestos a
   * propósito: un botón encima del texto impediría seleccionarlo, que es de
   * donde salen los subrayados.
   *
   * `desplaceX` es la posición del iframe cuando el clic viene de dentro del
   * libro, donde las coordenadas son de otro documento. Desde la página vale 0.
   */
  function alClicEnPagina(e: MouseEvent, desplaceX = 0, docLibro?: Document) {
    if (escribiendoNota) return;

    // Con selección viva el clic es el final de un arrastre, no una intención
    // de pasar página. Se pregunta al documento correcto: el del libro tiene su
    // propia selección, separada de la de la página.
    const sel = docLibro ? docLibro.getSelection() : window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;

    // Y no le roba el clic a un enlace o una nota al pie del propio EPUB.
    //
    // Los dos flotantes van enteros y no sólo sus botones: entre «Subrayar» y
    // «Nota» hay un hueco de 4px, y alrededor de los tres hay relleno. Con sólo
    // los botones en la lista, un dedo que cae ahí —o un clic un píxel corto—
    // pasaba de página con la selección viva delante. Comprobado en pantalla.
    const destino = e.target as Element | null;
    if (destino?.closest?.('button, a, textarea, input, .accion-seleccion, .caja-nota')) return;

    if (!contenedor) return;
    const caja = contenedor.getBoundingClientRect();
    const x = (e.clientX + desplaceX - caja.left) / caja.width;

    quieto();
    if (x < 0.33) vista?.prev();
    else if (x > 0.67) vista?.next();
    else {
      cromo = !cromo;
      seleccion = null;
    }
  }

  /**
   * Cancela el temporizador que esconde el cromo.
   *
   * Cualquier interacción deliberada lo llama primero: si alguien acaba de
   * tocar un botón, el reloj no le puede sacar la barra de abajo del dedo.
   */
  function quieto() {
    if (relojCromo) {
      clearTimeout(relojCromo);
      relojCromo = null;
    }
  }

  /** Trae el cromo y lo deja quieto. Lo llama todo lo que abre un panel. */
  function traerCromo() {
    quieto();
    cromo = true;
  }

  /**
   * Busca en TODO el libro. Va soltando resultados por sección a medida que los
   * encuentra, así que la lista se llena mientras recorre en vez de esperar al
   * final — en un libro de mil páginas eso es la diferencia entre útil e
   * inservible.
   *
   * `view.search` además dibuja cada coincidencia sobre el texto por su cuenta:
   * las mete como anotaciones con un prefijo propio, y `clearSearch` las quita.
   * Por eso no hay que pintar nada acá.
   */
  async function buscar(texto: string) {
    const query = texto.trim();
    const mia = ++generacionBusqueda;

    vista?.clearSearch();
    resultados = [];
    consulta = query;

    if (!query) {
      buscando = false;
      buscado = false;
      return;
    }

    buscando = true;
    buscado = true;
    try {
      // El trazo se pide EXPLÍCITO. Por defecto foliate usa `Overlayer.outline`,
      // que encajona cada coincidencia en un rectángulo ROJO: en este sistema el
      // rojo es `--alarma` y una coincidencia no es un error. Se usa el mismo
      // subrayado en acento que llevan los subrayados propios — el filete es el
      // lenguaje de la casa.
      const { Overlayer } = await import('$lib/vendor/foliate-js/overlayer.js');
      for await (const bruto of vista!.search({
        query,
        draw: Overlayer.underline,
        drawOptions: { color: 'var(--acento)' }
      })) {
        // Otra búsqueda empezó mientras esta recorría: se abandona sin escribir.
        if (mia !== generacionBusqueda) return;
        if (bruto === 'done') break;
        if (!bruto.subitems?.length) continue;
        resultados = [
          ...resultados,
          {
            rotulo: bruto.label?.trim() || m.lector_sin_titulo(),
            items: bruto.subitems.map((s) => ({ cfi: s.cfi, ...s.excerpt }))
          }
        ];
      }
    } catch {
      // Una búsqueda que falla no rompe la lectura: la lista queda como esté.
    } finally {
      if (mia === generacionBusqueda) buscando = false;
    }
  }

  function limpiarBusqueda() {
    generacionBusqueda++;
    vista?.clearSearch();
    resultados = [];
    consulta = '';
    buscando = false;
    buscado = false;
  }

  function cambiarEscala(delta: number) {
    escala = Math.min(MAX, Math.max(MIN, escala + delta));
    aplicarEstilos();
    guardarAjustes();
  }

  /**
   * El tamaño y los colores del cuerpo del libro.
   *
   * Va por `renderer.setStyles` y NO por CSS de esta pantalla, que es como
   * estaba y por lo que ni el zoom ni el tema funcionaban: el libro se pinta
   * dentro de un iframe, y ni una regla ni una variable CSS cruzan esa
   * frontera. `setStyles` inyecta la hoja dentro del documento del libro
   * (`paginator.js:1101`), que es el único sitio donde el texto la ve.
   *
   * Por eso los colores se pasan **resueltos**: `var(--texto-cuerpo)` allá
   * adentro no significa nada, así que se lee su valor calculado de esta página
   * y viaja el color literal.
   *
   * Se guarda en el renderer, así que las secciones que se carguen después
   * salen ya con todo puesto (`paginator.js:1011`).
   */
  function aplicarEstilos() {
    if (!vista) return;

    /*
      Los colores se RESUELVEN de este lado y viajan como valores.
      Dentro del iframe `var(--token)` no significa nada: allá no llegó ni una
      hoja de la aplicación, y no puede llegar.

      Y cuando el tema del libro no es «sistema» se resuelven desde un elemento
      de mentira con ese `data-tema`, no desde `documentElement`: es lo que
      permite leer en sepia con la app de noche. El elemento vive lo que dura la
      lectura de sus variables y se va.
    */
    const fuente = document.createElement('div');
    if (temaLibro !== 'sistema') {
      fuente.dataset.tema = temaLibro;
      fuente.style.display = 'none';
      document.body.appendChild(fuente);
    }
    const raiz = getComputedStyle(temaLibro === 'sistema' ? document.documentElement : fuente);
    const token = (n: string) => raiz.getPropertyValue(n).trim();
    const tinta = token('--texto-cuerpo');
    const papel = token('--superficie-pagina');
    const enlace = token('--texto-enlace');
    if (fuente.isConnected) fuente.remove();

    // La zona de lectura toma el papel del LIBRO, no el de la app. Sin esto el
    // libro en sepia quedaba como un rectángulo claro flotando sobre el fondo
    // oscuro de la aplicación, con dos bordes duros a los costados.
    papelDelLibro = papel;

    // La tipografía del libro: la suya, o una de las dos del sistema.
    const familia =
      tipografia === 'serif' ? token('--fuente-titulo')
        : tipografia === 'sans' ? token('--fuente-interfaz')
          : null;
    const forzarFamilia = familia
      ? `html, body, p, div, span, li, td, th, blockquote { font-family: ${familia} !important; }`
      : '';

    // De noche hay que ir más allá de `html` y `body`. Un EPUB que trae su
    // propio color de texto —negro, o el rojo del Borges de la biblioteca—
    // quedaría ilegible sobre fondo oscuro, y el libro gana porque su regla es
    // más específica. Se neutraliza el color de los elementos de texto, y solo
    // de noche: de día el color del libro no molesta y es suyo.
    const forzarTinta = libroEsOscuro()
      ? `p, div, span, li, td, th, blockquote, h1, h2, h3, h4, h5, h6 {
           color: ${tinta} !important;
         }`
      : '';

    vista.renderer.setStyles?.(`
      html {
        font-size: ${escala}% !important;
        color: ${tinta} !important;
        background: ${papel} !important;
      }
      body { color: ${tinta} !important; background: transparent !important; }
      a, a:visited { color: ${enlace} !important; }
      ${forzarTinta}
      ${forzarFamilia}
    `);
  }

  /**
   * Si el CUERPO DEL LIBRO queda sobre fondo oscuro.
   *
   * No es lo mismo que el tema de la app: con «Aa» se puede leer en sepia con la
   * interfaz de noche. Sólo «noche» —del libro o heredado— es oscuro.
   */
  function libroEsOscuro(): boolean {
    if (temaLibro === 'noche') return true;
    if (temaLibro === 'dia' || temaLibro === 'sepia') return false;
    const elegido = document.documentElement.dataset.tema;
    if (elegido === 'noche') return true;
    if (elegido === 'dia') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  /**
   * Salta a un sitio elegido en el riel.
   *
   * En el teléfono el riel tapa el texto, así que elegir algo tiene que
   * cerrarlo: si no, se salta a un sitio que no se ve. La excepción son las
   * marcas: ahí el panel no es un menú de destinos sino el sitio donde se copia
   * la cita, se corrige la nota y se borra, y tocar el renglón además destapa
   * esas tres acciones. Por eso el riel decide.
   */
  function irA(destino: string, cerrar = true) {
    if (cerrar && !hayEspacioParaRiel()) rielAbierto = false;
    vista?.goTo(destino);
  }

  function alternarRiel() {
    // Abrir un panel es una intención deliberada: el reloj no puede esconder la
    // barra desde la que se acaba de tocar.
    traerCromo();
    rielAbierto = !rielAbierto;
    localStorage.setItem(CLAVE_RIEL, rielAbierto ? 'abierto' : 'cerrado');
  }

  const hayEspacioParaRiel = () => window.matchMedia('(min-width: 60rem)').matches;

  function alTeclado(evento: KeyboardEvent) {
    // Con una nota abierta las flechas escriben, no pasan página.
    if (escribiendoNota) {
      if (evento.key === 'Escape') cancelarNota();
      return;
    }
    // Con shift, las flechas seleccionan texto — es lo que espera cualquiera que
    // venga de un procesador de textos, y `paginator.js` ya rastrea esa
    // selección por teclado con su propio `isKeyboardSelecting`.
    if (!evento.shiftKey) {
      if (evento.key === 'ArrowRight') vista?.next();
      if (evento.key === 'ArrowLeft') vista?.prev();
    }
    if (evento.key === 'Escape') {
      seleccion = null;
      rielAbierto = false;
      // Escape es la salida de teclado del cromo escondido: sin esto, quien no
      // usa el ratón no tendría cómo recuperar los controles.
      traerCromo();
    }
  }

  // --- Marcas -------------------------------------------------------------

  /**
   * Engancha la captura de selección al documento de cada sección.
   *
   * foliate no emite ningún evento de selección para la aplicación: el
   * `selectionchange` de `paginator.js` es interno, lo usa para paginar. El
   * único punto de entrada es este `load`, que trae el documento del libro y
   * su índice de sección — y el índice hace falta para `getCFI`.
   */
  function alCargarSeccion(evento: CargaSeccion) {
    const { doc, index } = evento.detail;

    // Con el índice derivado, la sección que se acaba de abrir puede decir su
    // título de verdad. Se mejora sólo ésa: las demás siguen con el nombre del
    // fichero hasta que les toque.
    if (indiceDerivado && indice[index]) {
      const rotulo = rotuloDesdeDocumento(doc);
      if (rotulo && rotulo !== indice[index].label) {
        indice = indice.map((it, i) => (i === index ? { ...it, label: rotulo } : it));
      }
    }

    /*
      Las flechas TAMBIÉN acá, y no solo en `window`. Sin esto no se pasa de
      página en un ordenador, que era el único modo de pasarla.

      El libro se renderiza en un `<iframe>` dentro de un shadow root CERRADO
      (`paginator.js:214` y `:430`), y un `keydown` dentro de un iframe no
      propaga a la ventana padre: es una frontera dura del navegador, no una
      cuestión de burbujeo. Así que `<svelte:window onkeydown>` no se enteraba.

      Y no hace falta ni hacer clic en el texto para caer ahí: el propio
      paginador devuelve el foco al iframe cada vez que carga una sección
      —`if (hasFocus) this.focusView()`, `paginator.js:1000`—, así que basta con
      haberlo tocado una vez para que deje de funcionar el resto de la sesión.

      foliate no trae navegación por teclado propia: su único `keydown`
      (`paginator.js:601`) es para rastrear la selección. Este es el sitio donde
      engancharla, el mismo `load` del que ya sale el documento de la sección.
    */
    doc.addEventListener('keydown', alTeclado);

    /*
      El clic para pasar de página, por la misma frontera y por el mismo motivo
      que las flechas: dentro del iframe, un evento no llega a la ventana padre.

      Las coordenadas que trae son del DOCUMENTO DEL LIBRO, no de la página. Hay
      que sumarles la posición del iframe —igual que ya se hace más abajo para
      colocar la acción de selección— o los tercios caen donde no son.
    */
    doc.addEventListener('click', (e) => {
      const marco = doc.defaultView?.frameElement?.getBoundingClientRect();
      alClicEnPagina(e as MouseEvent, marco?.left ?? 0, doc);
    });

    doc.addEventListener('pointerup', () => {
      const sel = doc.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        if (!escribiendoNota) seleccion = null;
        return;
      }

      const rango = sel.getRangeAt(0);
      const texto = sel.toString().trim();
      if (!texto) return;

      const cfi = vista?.getCFI(index, rango);
      if (!cfi) return;

      /*
        Dónde poner la acción flotante.

        El rectángulo del rango está en coordenadas del IFRAME, así que se le
        suma la posición del iframe dentro de la página.

        Y va ARRIBA O ABAJO según dónde cayó la selección: si el rango está en
        la mitad de arriba, la acción sale debajo; si está en la mitad de abajo,
        encima. Antes salía siempre arriba y tapaba justo lo que se acababa de
        marcar —en la captura de la revisión cubría el renglón subrayado y los
        dos siguientes.

        La `x` se acota a los bordes de la zona para que una selección al filo
        no empuje la acción fuera de la pantalla.
      */
      const r = rango.getBoundingClientRect();
      const marco = doc.defaultView?.frameElement?.getBoundingClientRect();
      const caja = contenedor?.getBoundingClientRect();
      const desplaceX = marco?.left ?? 0;
      const desplaceY = marco?.top ?? 0;

      const centro = r.left + r.width / 2 + desplaceX;
      const arriba = r.top + desplaceY;
      const abajoDelRango = r.bottom + desplaceY;

      // MEDIO_ACCION: la mitad del ancho de la acción flotante. No se mide en
      // vivo porque todavía no está en el DOM cuando se decide dónde ponerla.
      // Con los tres botones —Subrayar · Nota · Copiar, en una fila `nowrap`—
      // mide 250px, o sea 125 de medio: medido con `getBoundingClientRect` en
      // una selección al filo derecho. 130 deja el margen justo.
      const MEDIO_ACCION = 130;
      const enMitadDeArriba = caja ? arriba - caja.top < caja.height / 2 : true;

      seleccion = {
        cfi,
        extracto: texto,
        x: caja
          ? Math.min(caja.right - MEDIO_ACCION, Math.max(caja.left + MEDIO_ACCION, centro))
          : centro,
        y: enMitadDeArriba ? abajoDelRango : arriba,
        abajo: enMitadDeArriba
      };
    });
  }

  /** El trazo. `addAnnotation` solo resuelve el ancla y pide que se dibuje. */
  async function alDibujarMarca(evento: DibujarMarca) {
    const { Overlayer } = await import('$lib/vendor/foliate-js/overlayer.js');
    // Subrayado y no resaltado: el resaltado es un lavado de color y este
    // sistema no tiene ni una transparencia. El filete es su lenguaje.
    evento.detail.draw(Overlayer.underline, { color: 'var(--acento)' });
  }

  function alTocarMarca(evento: MostrarMarca) {
    const laMarca = marcas.find((x) => x.cfi === evento.detail.value);
    if (!laMarca) return;
    // En Marcas, no en Índice: se tocó un subrayado del texto, así que lo que
    // se fue a ver es esa marca. Abrir la tabla de contenidos obligaba a buscar
    // la solapa a mano — el riel ya tenía cómo hacerlo y este sitio no lo usaba.
    solapa = 'marcas';
    rielAbierto = true;
  }

  /**
   * Vuelve a poner las marcas sobre el texto.
   *
   * Hace falta en cada `create-overlay` porque el overlayer de una sección
   * nace vacío: sin esto, un subrayado desaparece al salir del capítulo y
   * volver. `addAnnotation` ignora las que no caen en la sección renderizada.
   */
  function redibujarMarcas() {
    for (const marca of marcas) {
      if (marca.tipo === 'marcapagina') continue;
      vista?.addAnnotation({ value: marca.cfi }).catch(() => {
        // Un CFI que ya no resuelve —el libro cambió en Calibre— no debe
        // romper el resto del dibujado.
      });
    }
  }

  const urlMarcas = $derived(`/leer/${libro.ejemplarId}/marcas`);

  async function crearMarca(datos: {
    tipo: Marca['tipo'];
    cfi: string;
    extracto?: string | null;
    texto?: string | null;
    extractoPagina?: string | null;
  }) {
    errorMarca = null;
    try {
      const r = await fetch(urlMarcas, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // El capítulo sale de acá y no de cada llamada: es de dónde está el
        // libro AHORA, igual que la fracción, y las tres marcas lo quieren.
        body: JSON.stringify({ ...datos, fraccion: porcentaje, capitulo })
      });
      if (!r.ok) throw new Error((await r.json()).message ?? m.lector_error_guardar());

      const creada: Marca = await r.json();
      // Se reemplaza si ya existía una en el mismo sitio: el servidor hace
      // upsert sobre (usuario, edición, formato, cfi) y devuelve la fila viva.
      marcas = [...marcas.filter((x) => x.id !== creada.id), creada]
        .sort((a, b) => a.fraccion - b.fraccion || a.id - b.id);

      // El `.catch` por el mismo motivo que en `redibujarMarcas`: un CFI que ya
      // no resuelve no debe convertirse en un rechazo sin capturar.
      if (creada.tipo !== 'marcapagina') {
        vista?.addAnnotation({ value: creada.cfi }).catch(() => {});
        // El servidor acaba de abrir una lectura en 'leyendo' —subrayar o
        // anotar lo declara— y la barra tiene que decirlo sin recargar. La
        // condición espeja la del servidor: sobre una lectura cerrada no
        // reabre nada, así que ahí tampoco cambia el botón.
        if (!cerrada) leyendo = true;
      }
      return creada;
    } catch (e) {
      fallar(e instanceof Error ? e.message : m.lector_error_guardar_marca());
      return null;
    }
  }

  async function borrarMarca(id: number) {
    const laMarca = marcas.find((x) => x.id === id);
    try {
      const r = await fetch(urlMarcas, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id })
      });
      if (!r.ok) throw new Error((await r.json()).message ?? m.lector_error_borrar());

      marcas = marcas.filter((x) => x.id !== id);
      if (laMarca && laMarca.tipo !== 'marcapagina') {
        vista?.deleteAnnotation({ value: laMarca.cfi }).catch(() => {});
      } else if (laMarca) {
        // Quitar el marcador se hace desde tres sitios —la barra, la esquina
        // doblada y el riel— y en dos de ellos lo único que cambia es que
        // desaparece un dibujo pequeño. Conviene decirlo.
        avisar(m.lector_aviso_marcador_quitado());
      }
    } catch (e) {
      fallar(e instanceof Error ? e.message : m.lector_error_borrar_marca());
    }
  }

  /**
   * Corrige el texto de una nota ya escrita, desde el riel.
   *
   * PATCH y no POST: el POST hace upsert por CFI, así que cambiar una palabra
   * obligaría a volver a mandar el rango entero.
   */
  async function editarNota(id: number, texto: string) {
    errorMarca = null;
    try {
      const r = await fetch(urlMarcas, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, texto })
      });
      if (!r.ok) throw new Error((await r.json()).message ?? m.lector_error_guardar());

      const editada: Marca = await r.json();
      marcas = marcas.map((x) => (x.id === editada.id ? editada : x));
      avisar(m.lector_aviso_nota_corregida());
      return true;
    } catch (e) {
      fallar(e instanceof Error ? e.message : m.lector_error_guardar_nota());
      return false;
    }
  }

  /**
   * Deja una cita en el portapapeles, con su procedencia.
   *
   * Es la otra mitad de subrayar en digital —junto con poder corregir la nota— y
   * hasta ahora el panel era de sólo lectura salvo para borrar.
   *
   * `writeText` sólo existe en contexto seguro y puede negarse sin más: si falla
   * se dice, porque quien copió se va a ir a pegar la cita a otra parte y ahí no
   * hay forma de enterarse.
   */
  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(m.lector_aviso_cita_copiada());
    } catch {
      fallar(m.lector_error_copiar());
    }
  }

  function copiarMarca(id: number) {
    const laMarca = marcas.find((x) => x.id === id);
    if (!laMarca) return;
    copiar(citaConProcedencia({
      // Un marcapáginas no seleccionó nada: lo suyo es el arranque de la página.
      extracto:
        (laMarca.tipo === 'marcapagina' ? laMarca.extractoPagina : laMarca.extracto) ?? '',
      titulo: libro.titulo,
      autores: libro.autores,
      capitulo: laMarca.capitulo,
      nota: laMarca.texto
    }));
  }

  function copiarSeleccion() {
    if (!seleccion) return;
    copiar(citaConProcedencia({
      extracto: seleccion.extracto,
      titulo: libro.titulo,
      autores: libro.autores,
      capitulo
    }));
    seleccion = null;
  }

  async function marcarPagina() {
    // De `posicionActual` y NO de `pendiente`: ver el docblock de aquella.
    if (!posicionActual) {
      fallar(m.lector_error_sin_posicion());
      return;
    }
    // Con el arranque de la página: un marcapáginas sin texto no es un
    // marcapáginas, es una entrada de registro.
    const creada = await crearMarca({
      tipo: 'marcapagina',
      cfi: posicionActual.cfi,
      extractoPagina: textoPagina
    });
    if (creada) avisar(m.lector_aviso_pagina_marcada());
    rielAbierto = true;
  }

  async function subrayar() {
    if (!seleccion) return;
    // `citar` y no el texto crudo: un subrayado largo se guarda por su principio
    // Y su final con «…» en medio, que es como se cita. Y 160 caracteres, no 90:
    // el riel ya recorta a tres renglones, así que lo guardado no manda en el
    // alto de la lista y es lo que sirve para copiar.
    const creada = await crearMarca({
      tipo: 'subrayado',
      cfi: seleccion.cfi,
      extracto: citar(seleccion.extracto, LARGO_CITA)
    });
    if (creada) avisar(m.lector_aviso_subrayado());
    seleccion = null;
  }

  function empezarNota() {
    escribiendoNota = true;
    textoNota = '';
  }

  function cancelarNota() {
    escribiendoNota = false;
    textoNota = '';
    seleccion = null;
  }

  async function guardarNota() {
    if (!seleccion || !textoNota.trim()) return;
    const creada = await crearMarca({
      tipo: 'nota',
      cfi: seleccion.cfi,
      extracto: citar(seleccion.extracto, LARGO_CITA),
      texto: textoNota
    });
    if (creada) avisar(m.lector_aviso_nota_guardada());
    cancelarNota();
  }
</script>

<svelte:window onkeydown={alTeclado} onpagehide={guardarAlSalir} />

<div class="lector">

  <div class="zona" class:con-riel={rielAbierto}>
  <!--
    El clic va acá, sobre el contenedor de la página, y NO sobre botones
    superpuestos: un botón encima del texto impediría seleccionarlo, que es de
    donde salen los subrayados.

    `role`/`tabindex` no: el teclado ya tiene las flechas y Escape para lo mismo,
    y anunciar la zona de texto como un botón sería mentir sobre lo que es. Por
    eso el aviso de accesibilidad de Svelte se silencia con motivo.
  -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="pagina"
    class:una-columna={columnas === 1}
    style={papelDelLibro ? `background: ${papelDelLibro}` : undefined}
    bind:this={contenedor}
    onclick={(e) => alClicEnPagina(e)}
  >
    {#if errorMarca}<p class="error flotante">{errorMarca}</p>{/if}

    <!-- Sobre la cubierta, lo único que se quiere hacer es entrar. `goToTextStart`
         de foliate salta al cuerpo saltándose tapa, créditos e índice. -->
    {#if enLaCubierta && !cargando && !errorCarga}
      <div class="entrar-al-libro">
        <button type="button" onclick={empezarALeer}>{m.lector_empezar()}</button>
      </div>
    {/if}

    <!--
      La esquina doblada: esta página está marcada.
      Va en ESTE documento y no dentro del libro — el contenido vive en un
      iframe con shadow root cerrado, y además inyectarle nada al EPUB sería
      escribir en algo que no es nuestro.

      Es un botón porque quita el marcador: es donde uno lo busca, y hasta ahora
      había que abrir el riel y encontrarlo en la lista.
    -->
    {#if marcapaginaAqui}
      <button
        type="button"
        class="esquina-marcada"
        onclick={() => borrarMarca(marcapaginaAqui.id)}
        aria-label={m.lector_quitar_marcador_pagina()}
        title={m.lector_quitar_marcador_pagina()}
      ><span class="doblez"></span></button>
    {/if}

    <!--
      La acción de la selección. Se coloca sobre el texto seleccionado con las
      coordenadas que devolvió el rango, corregidas por la posición del iframe:
      lo que se marca tiene que estar donde se está mirando.
    -->
    {#if seleccion && !escribiendoNota}
      <div
        class="accion-seleccion"
        class:debajo={seleccion.abajo}
        style="left: {seleccion.x}px; top: {seleccion.y}px"
      >
        <button type="button" onclick={subrayar}>{m.lector_subrayar()}</button>
        <button type="button" class="secundario" onclick={empezarNota}>{m.lector_nota()}</button>
        <!-- «Copiar» a secas y no «Copiar la cita» como en el riel: acá el texto
             está a la vista y el botón cae al lado de otros dos igual de
             cortos. Copia lo mismo, con procedencia. -->
        <button type="button" class="secundario" onclick={copiarSeleccion}>{m.lector_copiar()}</button>
      </div>
    {/if}

    {#if seleccion && escribiendoNota}
      <!-- Junto al párrafo anotado, no arriba a la izquierda: se está
           escribiendo SOBRE ese texto y hay que poder verlo.

           Anclada siempre por ARRIBA y nunca por abajo, aunque el rango esté en
           la mitad inferior: el teclado de Android sube desde el borde de abajo
           y se llevaría la caja con él. -->
      <div class="caja-nota" style="top: {seleccion.abajo ? seleccion.y : Math.max(0, seleccion.y - 260)}px">
        <p class="extracto-nota">{seleccion.extracto}</p>
        <!-- svelte-ignore a11y_autofocus -->
        <textarea
          bind:value={textoNota}
          rows="3"
          autofocus
          placeholder={m.lector_nota_placeholder()}
        ></textarea>
        <div class="acciones-nota">
          <button type="button" onclick={guardarNota} disabled={!textoNota.trim()}>
            {m.lector_guardar_nota()}
          </button>
          <button type="button" class="secundario" onclick={cancelarNota}>{m.accion_cancelar()}</button>
        </div>
      </div>
    {/if}

    {#if cargando}
      <p class="vacio">
        {m.lector_abriendo({ titulo: libro.titulo })}{#if tamano} — {tamano}{/if}…
        {#if esPesado}
          <br />{m.lector_pesado()}
        {/if}
      </p>
    {/if}
    {#if errorCarga}
      <p class="error">
        {m.lector_error_abrir()} {errorCarga}
        <br />
        <a href="/ebook/{libro.ejemplarId}/{libro.formatoUrl}">
          {m.lector_descargar_aparte()}
        </a>
      </p>
    {/if}
  </div>

  <!--
    La barra y el pie viven DENTRO de la zona, no fuera.
    Son hermanos de `.pagina` y del riel, y en un solo contexto de apilado:
    texto (auto) < cromo (5) < riel (6). Colgando de `.lector` quedaban en otro
    contexto y se estiraban por encima del riel — comprobado con
    `elementFromPoint`, que sobre la cabecera del riel devolvía un botón de la
    barra y sobre su borde inferior devolvía el pie.
  -->
    <!-- `inert` además de invisible: un control transparente sigue siendo tocable
         y sigue estando en el tabulador. Sin esto, con el cromo escondido el
         primer Tab caería en un botón que nadie ve. -->
    <header class="barra" class:oculto={!cromo} inert={!cromo}>
      <a class="salir" href="/obra/{libro.obraId}">{m.lector_salir()}</a>

      <span class="obra">
        <span class="titulo-obra">{libro.titulo}</span>
        {#if libro.autores}<span class="autores-obra">{libro.autores}</span>{/if}
      </span>

      <span class="controles">
        <!--
          Aparece SOLO después de un salto interno, y por eso no se llama
          «Volver»: al lado está el «← Volver» que sale del lector, y dos
          controles con el mismo nombre y destinos distintos en la misma barra es
          una trampa. Al desaparecer cuando no hay a dónde volver, tampoco
          conviven salvo cuando de verdad hace falta.
        -->
        {#if puedeVolver}
          <button type="button" class="secundario" onclick={volverAlTexto}
          >{m.lector_volver_atras()}</button>
        {/if}

        <!-- Dice lo que va a hacer, no lo que hay: sobre una página ya marcada
             el mismo botón la quita. Antes había que abrir el riel y buscarla
             en la lista para deshacerlo. -->
        {#if marcapaginaAqui}
          <button type="button" class="secundario"
            onclick={() => borrarMarca(marcapaginaAqui.id)}>{m.lector_quitar_marca()}</button>
        {:else}
          <button type="button" class="secundario" onclick={marcarPagina}>{m.lector_marcar()}</button>
        {/if}

        <!-- «Índice» a secas: el contador de marcas vive en la solapa Marcas del
             riel, que es donde se actúa sobre ellas. Repetirlo acá gastaba el
             control más ancho de la barra en un número que no se toca. -->
        <button
          type="button"
          class="secundario"
          aria-expanded={rielAbierto}
          onclick={alternarRiel}
        >{m.lector_indice()}</button>

        <!-- «Aa» es tipografía, no un pictograma: el sistema no admite iconos en
             esta barra. El `120%` que estaba acá era un dato de desarrollo
             —nadie lee en porcentaje de raíz— y se fue adentro, al lado de su
             propio control. -->
        <button
          type="button"
          class="secundario"
          aria-expanded={ajustesAbiertos}
          onclick={alternarAjustes}
        >Aa</button>

        <!-- El único icono de esta barra, y por la regla que ya siguen la lupa y
             el interruptor de paleta: entra donde la palabra no cabe, y su
             nombre no desaparece — se muda al `aria-label`. -->
        {#if hayPantallaCompleta}
          <button
            type="button"
            class="secundario solo-escritorio"
            aria-pressed={enPantallaCompleta}
            aria-label={enPantallaCompleta
              ? m.lector_salir_pantalla_completa()
              : m.lector_pantalla_completa()}
            title={enPantallaCompleta
              ? m.lector_salir_pantalla_completa()
              : m.lector_pantalla_completa()}
            onclick={alternarPantallaCompleta}
          ><Icono nombre={enPantallaCompleta ? 'minimizar' : 'maximizar'} /></button>
        {/if}
      </span>
    </header>

    <!--
      Los ajustes de lectura, detrás de «Aa».
      Cinco: tamaño, columnas, modo, tipografía y tema del libro. El tamaño se
      mudó acá desde la barra con su `120%` al lado, que allá arriba era un dato
      de desarrollo ocupando sitio en la fila más disputada.

      Va anclado bajo la barra y no en el riel: es una preferencia de este rato,
      no contenido del libro.
    -->
    {#if ajustesAbiertos && cromo}
      <div class="ajustes" role="group" aria-label={m.lector_ajustes_aria()}>
        <p class="fila-ajuste">
          <span class="rotulo-ajuste">{m.lector_tamano_texto()}</span>
          <span class="control-ajuste">
            <button
              type="button" class="secundario chico" onclick={() => cambiarEscala(-PASO)}
              disabled={escala <= MIN} aria-label={m.lector_achicar()}
            >A−</button>
            <span class="valor-escala">{escala}%</span>
            <button
              type="button" class="secundario chico" onclick={() => cambiarEscala(PASO)}
              disabled={escala >= MAX} aria-label={m.lector_agrandar()}
            >A+</button>
          </span>
        </p>

        <!-- Dos columnas de 700px son ~110 caracteres por renglón: el doble de
             lo que el sistema fija para prosa, y hasta ahora no se podía elegir. -->
        <p class="fila-ajuste">
          <span class="rotulo-ajuste">{m.lector_columnas()}</span>
          <span class="control-ajuste pastillas">
            {#each [1, 2] as n (n)}
              <button
                type="button" class="pastilla" class:elegida={columnas === n}
                aria-pressed={columnas === n}
                onclick={() => { columnas = n as 1 | 2; aplicarAjustes(); }}
              >{n === 1 ? m.lector_columnas_una() : m.lector_columnas_dos()}</button>
            {/each}
          </span>
        </p>

        <p class="fila-ajuste">
          <span class="rotulo-ajuste">{m.lector_modo()}</span>
          <span class="control-ajuste pastillas">
            {#each ['paginado', 'continuo'] as opcion (opcion)}
              <button
                type="button" class="pastilla" class:elegida={modo === opcion}
                aria-pressed={modo === opcion}
                onclick={() => { modo = opcion as 'paginado' | 'continuo'; aplicarAjustes(); }}
              >{opcion === 'paginado' ? m.lector_paginado() : m.lector_continuo()}</button>
            {/each}
          </span>
        </p>

        <p class="fila-ajuste">
          <span class="rotulo-ajuste">{m.lector_tipografia()}</span>
          <span class="control-ajuste pastillas">
            {#each [['serif', m.lector_serif()], ['sans', m.lector_sans()], ['libro', m.lector_del_libro()]] as [v, t] (v)}
              <button
                type="button" class="pastilla" class:elegida={tipografia === v}
                aria-pressed={tipografia === v}
                onclick={() => { tipografia = v as Tipografia; aplicarAjustes(); }}
              >{t}</button>
            {/each}
          </span>
        </p>

        <p class="fila-ajuste">
          <span class="rotulo-ajuste">{m.lector_tema_libro()}</span>
          <span class="control-ajuste pastillas">
            {#each [['sistema', m.lector_tema_sistema()], ['dia', m.lector_tema_dia()], ['sepia', m.lector_tema_sepia()], ['noche', m.lector_tema_noche()]] as [v, t] (v)}
              <button
                type="button" class="pastilla" class:elegida={temaLibro === v}
                aria-pressed={temaLibro === v}
                onclick={() => { temaLibro = v as TemaLibro; aplicarAjustes(); }}
              >{t}</button>
            {/each}
          </span>
        </p>
        <!-- Sin glosa debajo. El segmentado ya dice lo que hace —«Como la app ·
             Día · Sepia · Noche» no necesita que le expliquen que el tema del
             libro no es el de la app—, y dónde se guarda una preferencia es un
             detalle de implementación, no algo que quien lee tenga que saber.
             Los dos textos venían de la lista de copys del handout. -->
      </div>
    {/if}

    <!-- El aviso que reemplaza al sello permanente. `role="status"` y no
         `alert`: es una confirmación, no una interrupción. -->
    {#if aviso}
      <p class="aviso-lector" role="status">{aviso}</p>
    {/if}

    <!--
      La raya de progreso NO se esconde con el resto del pie: es lo único que
      queda en pantalla cuando el cromo se va, y es la única señal de por dónde va
      el libro. Por eso vive fuera de `.cifras`, que sí se oculta.
    -->
    <footer class="pie" class:desnudo={!cromo}>
      <!-- El único gráfico del sistema: una raya de 3px. -->
      <!--
        El único MAPA del libro que hay en pantalla, y hasta ahora no se podía
        tocar: era `role="img"`. Se arrastra para saltar y lleva una muesca por
        marca.

        El objetivo de toque crece a 44px mientras el cromo está visible: la raya
        sola de 3px es un blanco de ratón, no de pulgar. Con el cromo escondido
        vuelve a ser la raya fina y decorativa, y para saltar se trae el cromo.
      -->
      <span
        class="progreso"
        class:tocable={cromo}
        role="slider"
        tabindex={cromo ? 0 : -1}
        aria-label={m.lector_posicion_aria()}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={porcentaje}
        aria-valuetext="{porcentaje} por ciento"
        bind:this={rayaProgreso}
        onpointerdown={empezarArrastre}
        onpointermove={moverArrastre}
        onpointerup={soltarArrastre}
        onpointercancel={soltarArrastre}
        onkeydown={alTecladoEnRaya}
      >
        <span class="relleno" style="width: {arrastrando ?? porcentaje}%"></span>
        <!--
          Una muesca por marca. Acento para los marcapáginas y línea fuerte para
          subrayados y notas: son dos cosas distintas —una es «volvé acá», la
          otra es «acá dijiste algo»— y el sistema tiene exactamente dos trazos
          para distinguirlas sin inventar un tercer color.
        -->
        {#each marcas as marca (marca.id)}
          <span
            class="muesca"
            class:pagina={marca.tipo === 'marcapagina'}
            style="left: {marca.fraccion}%"
            title={m.lector_marca_tooltip({
              tipo:
                marca.tipo === 'marcapagina'
                  ? m.lector_marca_titulo()
                  : marca.tipo === 'nota'
                    ? m.lector_marca_nota()
                    : m.lector_marca_subrayado(),
              fraccion: marca.fraccion
            })}
          ></span>
        {/each}
      </span>
      <span class="cifras" class:oculto={!cromo} inert={!cromo}>
        {#if capitulo}<span class="capitulo">{capitulo}</span>{/if}

        <!--
          Hojear no publica: abrir el lector no marca nada y guardar la posición
          tampoco. Empezar a leer sigue siendo deliberado, y este es el botón.

          Baja de la barra al pie porque allá arriba competía por la fila más
          disputada de la pantalla. Y cuando la lectura YA está abierta no se
          dibuja nada: el sello «Leyendo» no hacía nada al tocarlo, y un control
          inerte en la barra es peor que ningún control. El estado se consulta
          en la ficha de la obra.
        -->
        {#if !leyendo}
          <form
            class="empezar"
            method="POST"
            action={cerrada ? '?/releer' : '?/leyendo'}
            use:enhance={() => async ({ result, update }) => {
              // Solo si de verdad se escribió. Las dos acciones pueden fallar
              // —las guardas de `releer` y el choque contra `lectura_abierta_uq`—
              // y darlo por hecho dejaría dicho «Leyendo» sin nada guardado.
              if (result.type === 'success') {
                leyendo = true;
                avisar(m.lector_aviso_leyendo());
              }
              await update({ reset: false });
            }}
          >
            <button type="submit" class="secundario chico"
            >{cerrada ? m.lector_releer() : m.lector_marcar_leyendo()}</button>
          </form>
        {/if}

        <!--
          De qué es el porcentaje. «2%» solo no decide nada; «3 de 11 del
          capítulo» decide si se sigue o se apaga la luz. Si el paginador no sabe
          las páginas de la sección —modo continuo, o una sección que aún no
          midió— cae a solo el porcentaje en vez de inventar un número.
        -->
        {#if paginaDelCapitulo}
          <span class="paginas">{paginaDelCapitulo}</span>
        {/if}
        <span class="pct">{porcentaje}%</span>
      </span>
    </footer>

    {#if rielAbierto}
      <!-- `bind:solapa` y no un valor inicial: este `{#if}` destruye el riel al
           cerrarlo, así que un estado local suyo se re-sembraría en cada
           reapertura y la elección de quien lee no duraría nada. -->
      <RielLector
        {indice} {indiceDerivado} {seccionActual}
        {marcas} {resultados} {buscando} {buscado} {consulta}
        onIr={irA} onBorrar={borrarMarca} onCopiar={copiarMarca} onEditar={editarNota}
        onBuscar={buscar} onLimpiarBusqueda={limpiarBusqueda} onCerrar={alternarRiel}
        bind:solapa
      />
    {/if}
  </div>

</div>

<style>
  /* Alto completo y sin scroll de página: el que pagina es el libro, dentro de
     su propio iframe. */
  /* UNA SOLA FILA para el texto, y el cromo encima.
     -------------------------------------------------------------------------
     Antes eran tres filas —barra, zona, pie— y el cromo EMPUJABA el texto. Con
     el cromo yéndose y volviendo eso significaría re-paginar el iframe entero
     en cada toque: foliate recalcula columnas al cambiar el alto, así que el
     lector perdería el renglón cada vez.

     Ahora la zona ocupa toda la altura, `.pagina` reserva el alto de las dos
     barras como margen, y barra y pie se superponen sobre ese margen. El texto
     no se mueve nunca. */
  .lector {
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    /* La columna, explícita y topada en 0. Sin esto la columna implícita es
       `auto`, o sea que se dimensiona por su contenido: con el riel abierto en
       un teléfono el ancho se iba a 452px sobre una pantalla de 390 y se salían
       la barra y el propio riel. Es el mismo motivo por el que `.app` declara
       las suyas en app.css. */
    grid-template-columns: minmax(0, 1fr);
    height: 100%;
    min-height: 0;
    background: var(--superficie-pagina);
  }

  .barra {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--espacio-3);
    padding: var(--espacio-3) var(--espacio);
    border-bottom: var(--borde);
    background: var(--superficie-nav);
    /* `grid-column: 1` NO es decorativo: la barra y el riel son hijos de la
       misma rejilla, y sin esto la barra se estira por encima del riel y le
       tapa la cabecera — el botón de cerrar deja de ser tocable y el clic cae
       en el control que quedó debajo. El riel va por encima (z-index 6) porque
       en el teléfono comparte columna con el texto. */
    position: absolute;
    /* `1 / 2` con el final EXPLÍCITO, no `grid-area: 1 / 1`. Para un hijo
       absoluto de una rejilla, una línea `auto` no resuelve a «una columna»
       sino al borde del contenedor: con el final en auto, la barra abarcaba
       también la columna del riel y le tapaba la cabecera. Medido: la barra
       iba de 0 a 1552 cuando el texto termina en 1264. */
    grid-row: 1 / 2;
    grid-column: 1 / 2;
    inset-inline: 0;
    top: 0;
    z-index: 5;
    align-self: start;
  }

  /* Se van juntos y vuelven juntos. `visibility` además de `opacity` para que
     no queden capturando el ratón mientras están invisibles; la transición la
     retiene hasta que termina el desvanecido. */
  .barra.oculto,
  .cifras.oculto {
    opacity: 0;
    visibility: hidden;
    transition: opacity var(--transicion), visibility 0s var(--transicion);
  }

  .barra,
  .cifras {
    transition: opacity var(--transicion);
  }

  /* Sin cromo el pie es solo la raya: se le van el fondo, el filete y el aire.
     Es lo único que queda en pantalla, y es la única señal de por dónde va el
     libro. */
  .pie.desnudo {
    background: none;
    border-top-color: transparent;
    padding-block: 0;
  }

  .salir {
    white-space: nowrap;
  }

  /* Debajo del único punto de quiebre del sistema no se dibuja: en un teléfono
     la barra del navegador ya se esconde sola y no hay cromo que ganar. */
  .solo-escritorio {
    display: none;
  }

  @media (min-width: 60rem) {
    .solo-escritorio {
      display: inline-flex;
      align-items: center;
    }
  }

  .obra {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .titulo-obra {
    font-family: var(--fuente-titulo);
    font-size: var(--texto-base);
    font-weight: var(--peso-semi);
    color: var(--texto-cuerpo);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .autores-obra {
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Envuelve, y hace falta desde que la barra tiene seis controles: en 390px
     no entran en un renglón y el último —«Marcar como leyendo»— se salía de la
     pantalla, recortado por el `overflow: hidden` del armazón. */
  .controles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--espacio-3);
  }

  /* EL PANEL DE «Aa» ---------------------------------------------------------
     Anclado bajo la barra, del lado del control que lo abre. */
  .ajustes {
    position: absolute;
    z-index: 6;
    /* Acotado a la columna del texto, igual que la barra y por lo mismo: sin el
       final EXPLÍCITO, un hijo absoluto de una rejilla se estira hasta el borde
       del contenedor y el panel caía encima del riel. */
    grid-row: 1 / 2;
    grid-column: 1 / 2;
    top: 4rem;
    inset-inline-end: var(--espacio);
    width: min(22rem, calc(100% - var(--espacio-8)));
    display: flex;
    flex-direction: column;
    gap: var(--espacio-4);
    padding: var(--espacio-6);
    background: var(--superficie-ficha);
    border: var(--borde-marcado);
    border-radius: var(--radio);
  }

  .fila-ajuste {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--espacio-4);
    margin: 0;
    flex-wrap: wrap;
  }

  .rotulo-ajuste {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--texto-apagado);
  }

  .control-ajuste {
    display: flex;
    align-items: center;
    gap: var(--espacio-3);
  }

  /* El patrón `.pastilla` del sistema, en fila y envolviendo: «La del libro» y
     «Como la app» son largas y en 22rem no entran cuatro en un renglón. */
  .pastillas {
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  /* El aviso que se va solo. Centrado sobre el pie, donde está la acción que
     lo dispara. */
  /* El objetivo de toque, sólo con el cromo visible. La raya sigue midiendo
     3px: lo que crece es la caja que la contiene, con el relleno centrado. */
  .progreso.tocable {
    height: var(--toque-min);
    display: flex;
    align-items: center;
    cursor: pointer;
    touch-action: none;
  }

  .progreso.tocable .relleno,
  .progreso.tocable .muesca {
    height: 3px;
  }

  .progreso.tocable .relleno {
    align-self: center;
  }

  /* Una muesca por marca. 1.5px: se ve y no tapa la raya. */
  .muesca {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    background: var(--linea-fuerte);
    pointer-events: none;
  }

  .progreso.tocable .muesca {
    align-self: center;
  }

  /* El marcapáginas en acento: es «volvé acá», no «acá dijiste algo». */
  .muesca.pagina {
    background: var(--acento);
  }

  /* La invitación de la cubierta, centrada sobre ella. */
  .entrar-al-libro {
    position: absolute;
    z-index: 4;
    inset-inline: 0;
    bottom: 18%;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }

  .entrar-al-libro button {
    pointer-events: auto;
  }

  .aviso-lector {
    position: absolute;
    z-index: 6;
    bottom: 4.5rem;
    inset-inline: 0;
    margin: 0 auto;
    width: fit-content;
    max-width: calc(100% - var(--espacio-8));
    padding: var(--espacio-3) var(--espacio-5);
    background: var(--superficie-ficha);
    border: var(--borde-marcado);
    border-radius: var(--radio);
    font-size: var(--texto-menor);
  }


  .valor-escala {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
    min-width: 4ch;
    text-align: center;
  }

  /*
    La zona de lectura: el texto y, si está abierto, el riel.

    En pantalla ancha son DOS columnas, así que el riel empuja el texto en vez
    de taparlo — se puede leer y consultar a la vez, que es la razón de que sea
    un riel. Por debajo del punto de quiebre es una sola columna y las dos
    cosas se superponen: en 390px no hay sitio para ambas, y fingir que lo hay
    deja el texto en un canuto.
  */
  .zona {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    position: relative;
  }

  /* En el teléfono ocupa el ancho entero y no una parte: si tapa el texto de
     todos modos, dejar una franja de 70px del libro asomando por el costado no
     es «se ve el texto», es un borde sucio. */
  /* Por ENCIMA de la barra y el pie (z-index 5). En el teléfono el riel comparte
     columna con el texto, así que si quedara debajo, el cromo le taparía la
     cabecera y su botón de cerrar dejaría de ser tocable. */
  .zona > :global(.riel) {
    grid-area: 1 / 1;
    z-index: 6;
    justify-self: end;
    width: 100%;
    background: var(--superficie-ficha);
  }

  /* 60rem es el ÚNICO punto de quiebre del sistema, el mismo del riel de
     navegación. No se agrega un segundo. */
  @media (min-width: 60rem) {
    .zona.con-riel {
      grid-template-columns: minmax(0, 1fr) var(--ancho-riel-lector);
    }

    .zona > :global(.riel) {
      grid-area: auto;
      width: auto;
      z-index: auto;
    }
  }

  /* El alto del cromo, reservado como margen. Es lo que permite que las barras
     se superpongan sin que el texto se mueva ni una vez. */
  .pagina {
    position: relative;
    min-height: 0;
    display: grid;
    grid-area: 1 / 1;
    padding-block: 4.5rem 5rem;
  }

  /* UNA columna no significa una columna ancha.
     `max-inline-size` del paginador decide CUÁNTAS columnas caben, no cuánto
     mide cada una: `columnWidth = size / divisor` (`paginator.js:733`). Con
     `max-column-count: 1` en un monitor, la columna se comía los 1250px —unos
     200 caracteres por renglón, cuatro veces la medida de lectura del sistema.
     Se topa el contenedor, que es lo que el paginador mide. */
  .pagina.una-columna > :global(foliate-view) {
    max-width: calc(var(--ancho-lectura) + 6rem);
    margin-inline: auto;
    width: 100%;
  }

  /* LA ESQUINA DOBLADA -------------------------------------------------------
     Esta página tiene marcapáginas. Un triángulo macizo en la esquina superior
     derecha, como la punta doblada de una hoja.

     `clip-path` y no el truco de bordes: el truco pide un elemento de 0×0 con
     cuatro bordes, y entonces la caja que se toca mide cero. Acá la caja mide
     los 44px de `--toque-min` que el sistema exige en todo control, y el
     recorte solo decide qué se ve.

     Sin sombra —el sistema no tiene ninguna—: lo que la despega del texto es el
     color macizo y estar en la esquina, donde no hay renglón que tapar. */
  /* El botón es una caja transparente y el triángulo lo pinta el `<span>` de
     dentro. Parece un rodeo y no lo es: `clip-path` recorta TAMBIÉN el anillo
     de foco, así que un botón recortado se quedaría sin el `outline` que
     `app.css` le da a todo control. Recortando solo el hijo, el foco funciona
     sin escribir una regla propia. */
  .esquina-marcada {
    position: absolute;
    z-index: 3;
    top: 0;
    right: 0;
    width: var(--toque-min);
    height: var(--toque-min);
    padding: 0;
    border: 0;
    border-radius: 0;
    min-height: 0;
    background: none;
    cursor: pointer;
  }

  .esquina-marcada .doblez {
    display: block;
    width: 100%;
    height: 100%;
    background: var(--acento);
    clip-path: polygon(100% 0, 0 0, 100% 100%);
  }

  /* Se apaga al pasar por encima en vez de encenderse: ya es lo más saturado de
     una pantalla que es texto, y lo que ofrece es QUITAR, no insistir. */
  .esquina-marcada:hover .doblez {
    background: var(--texto-apagado);
  }

  /* La acción que aparece al soltar una selección. `translate` la centra sobre
     el texto y la sube lo justo para no taparlo. */
  /* Por defecto ENCIMA del rango; con `.debajo`, debajo. La `x` ya viene
     acotada a los bordes de la zona, así que el `-50%` no la saca de pantalla. */
  .accion-seleccion {
    position: absolute;
    z-index: 3;
    transform: translate(-50%, calc(-100% - var(--espacio-2)));
    display: flex;
    gap: var(--espacio-2);
    padding: var(--espacio-2);
    white-space: nowrap;
    background: var(--superficie-ficha);
    border: var(--borde-marcado);
    border-radius: var(--radio);
  }

  /* El rango cayó en la mitad de ARRIBA: la acción baja y no lo tapa. */
  .accion-seleccion.debajo {
    transform: translate(-50%, var(--espacio-2));
  }

  /*
    Anclada ARRIBA y no abajo, que es donde estaba y por lo que el teclado de
    Android la tapaba. El teclado sube desde el borde inferior, así que lo de
    abajo es precisamente lo que se pierde; lo de arriba es inmune, sin
    depender de que el navegador redimensione el viewport. Encima del texto no
    estorba: el párrafo que se está anotando ya está seleccionado y visible.
  */
  .caja-nota {
    position: absolute;
    z-index: 3;
    /* `top` lo pone el marcado, junto al párrafo anotado. */
    inset-inline: var(--espacio-5);
    max-width: var(--ancho-lectura);
    margin-inline: auto;
    padding: var(--espacio-3);
    background: var(--superficie-ficha);
    border: var(--borde-marcado);
    border-radius: var(--radio-grande);
  }

  .extracto-nota {
    font-family: var(--fuente-titulo);
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    margin-bottom: var(--espacio-2);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .caja-nota textarea {
    width: 100%;
  }

  .acciones-nota {
    display: flex;
    gap: var(--espacio-2);
    margin-top: var(--espacio-2);
  }

  .error.flotante {
    position: absolute;
    z-index: 4;
    inset-block-start: var(--espacio-3);
    inset-inline: var(--espacio-5);
    max-width: var(--ancho-lectura);
    margin-inline: auto;
  }

  /* El tamaño de letra NO se pone acá. Esta regla existía y no hacía nada: el
     comentario decía que foliate «lo propaga al iframe», y no es cierto — el
     CSS no cruza la frontera de un documento. Lo hace `aplicarEstilos()` con
     `renderer.setStyles`, que inyecta la hoja dentro del libro. */

  .pagina .vacio,
  .pagina .error {
    place-self: center;
    max-width: var(--ancho-lectura);
    padding: var(--espacio);
    text-align: center;
  }

  .pie {
    display: flex;
    align-items: center;
    gap: var(--espacio-3);
    padding: var(--espacio-3) var(--espacio);
    border-top: var(--borde);
    background: var(--superficie-nav);
    /* Misma columna que la barra y por el mismo motivo: sin esto se estira
       sobre el riel y le solapa el borde inferior. */
    position: absolute;
    /* `1 / 2` con el final EXPLÍCITO, no `grid-area: 1 / 1`. Para un hijo
       absoluto de una rejilla, una línea `auto` no resuelve a «una columna»
       sino al borde del contenedor: con el final en auto, la barra abarcaba
       también la columna del riel y le tapaba la cabecera. Medido: la barra
       iba de 0 a 1552 cuando el texto termina en 1264. */
    grid-row: 1 / 2;
    grid-column: 1 / 2;
    inset-inline: 0;
    bottom: 0;
    z-index: 5;
    align-self: end;
    transition: background var(--transicion), padding var(--transicion);
  }

  .progreso {
    position: relative;
    flex: 1;
    height: 3px;
    background: var(--superficie-hundida);
    border-radius: 3px;
    overflow: hidden;
  }

  .relleno {
    display: block;
    height: 100%;
    background: var(--accion-fondo);
  }

  .cifras {
    display: flex;
    align-items: baseline;
    gap: var(--espacio-3);
    min-width: 0;
  }

  .capitulo {
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 40ch;
  }

  .pct {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }
</style>
