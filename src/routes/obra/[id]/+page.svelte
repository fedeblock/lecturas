<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import { fecha, cifra, decimal } from '$lib/formatos';
  import Lomo from '$lib/componentes/Lomo.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import Antiguedad from '$lib/componentes/Antiguedad.svelte';
  import Icono from '$lib/componentes/Icono.svelte';
  import Progreso from '$lib/componentes/Progreso.svelte';
  import DesglosePuntuaciones from '$lib/componentes/DesglosePuntuaciones.svelte';
  import Estrellas from '$lib/componentes/Estrellas.svelte';
  import Avatar from '$lib/componentes/Avatar.svelte';
  import { formatearTamano } from '$lib/tamano';
  import { formatoParaLeer } from '$lib/lector/formatos';
  import { nombreDeIdioma } from '$lib/idiomas';
  import { porLocalizacion } from '$lib/localizaciones';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  // Un ebook sin tamaño conocido sigue siendo descargable: lo que no se sabe
  // es cuánto ocupa, así que se dice, en vez de callarlo o inventar un 0 B.
  const etiquetaTamano = (bytes: number | null) =>
    formatearTamano(bytes) ?? m.obra_tamano_desconocido();

  // Ver la nota de /buscar: si el fichero desapareció de Calibre desde el
  // último sync, el navegador dibujaría su icono de imagen rota. Caemos al
  // lomo, como si nunca hubiera habido portada.
  let sinPortada = $state<number[]>([]);

  /* UNA operación abierta a la vez, y en el renglón del ejemplar al que le toca.
     Antes cada ejemplar físico llevaba hasta cuatro <details> —Prestar, Mover,
     Se lo pasó, Quién lo tuvo— que podían estar abiertos todos a la vez, cada
     uno con su título, su párrafo y su formulario de tres campos: dos ejemplares
     y la ficha era un formulario. Ninguna operación se saca; se saca el alto. */
  type OpEj =
    | 'prestar'
    | 'mover'
    | 'devolver'
    | 'pasar'
    | 'historial'
    | 'descargar'
    | 'enviarEmail'
    | 'baja';
  let opEj = $state<{ id: number; tipo: OpEj } | null>(null);
  const abrirEj = (id: number, tipo: OpEj) => {
    opEj = opEj && opEj.id === id && opEj.tipo === tipo ? null : { id, tipo };
  };
  const abiertaEj = (id: number, tipo: OpEj) =>
    Boolean(opEj && opEj.id === id && opEj.tipo === tipo);

  // La ficha bibliográfica: nueve campos que se editan una vez en la vida del
  // libro —o ninguna, si vino de Calibre—. Cerrada por defecto.
  let editandoFicha = $state<number | null>(null);

  /* ── Reseñas ──────────────────────────────────────────────────────────────
     El mismo tope que el servidor le pone al texto (`social/resenas.ts`) y que
     el mensaje de una recomendación dirigida. Está acá otra vez a propósito: el
     `maxlength` del textarea es lo que impide escribir 600 caracteres y perderlos
     al enviar, y el del servidor es el que no confía en el navegador. */
  const TEXTO_MAX = 500;

  let dialogo = $state<HTMLDialogElement | null>(null);
  let campoTexto = $state<HTMLTextAreaElement | null>(null);
  let puntaje = $state(0);
  let texto = $state('');
  // El botón de borrar pide confirmación en el sitio: se convierte en un botón
  // rojo con la palabra entera. Se rearma al cerrar el diálogo.
  let borrando = $state(false);

  // Qué vuelta de «Quién lo leyó» está pidiendo confirmación, o null. Una sola a
  // la vez: con varias abiertas la columna se llena de botones rojos y deja de
  // estar claro cuál se va a llevar qué.
  let confirmando = $state<number | null>(null);

  /**
   * Abrir el diálogo con la estrella que se clickeó ya puesta.
   *
   * Y con el texto anterior cargado, que es lo que hace que corregir el puntaje
   * de una reseña escrita no borre lo escrito: el formulario manda las dos cosas
   * siempre, así que un textarea vacío sería un borrado silencioso.
   */
  const abrirDialogo = (n = 0) => {
    // Sin argumento se abre SIN puntaje, que es como lo abre «Terminado». El
    // botón de guardar queda inhabilitado hasta que se elija una estrella: el
    // puntaje es NOT NULL con CHECK de 1 a 5, y un guardar que falla es peor que
    // uno apagado.
    puntaje = n;
    texto = data.resenaPropia?.texto ?? '';
    borrando = false;
    dialogo?.showModal();
    /*
      El foco va al cuadro de texto A MANO, y no es un adorno: sin esto el
      diálogo abría con las cinco estrellas apagadas aunque se hubiera clickeado
      la quinta.

      `showModal()` enfoca el primer elemento enfocable de dentro —que es la
      primera estrella— y el `onfocus` de `Estrellas` previsualiza hasta la
      estrella enfocada, así que el foco automático dibujaba una sola llena y
      tapaba la selección real. Mandar el foco al textarea lo apaga (el `onblur`
      de la estrella limpia la previsualización) y además es donde uno quiere
      escribir: el puntaje ya se eligió afuera.
    */
    campoTexto?.focus();
  };

  /**
   * Cierra el diálogo cuando el servidor contestó bien, y lo deja abierto cuando
   * contestó mal — con el error a la vista y lo escrito intacto.
   *
   * `update()` es lo que recarga los datos de la página; sin él la reseña nueva
   * no aparecería en la lista hasta refrescar a mano.
   */
  const alGuardar = () => async ({ result, update }: { result: { type: string }; update: () => Promise<void> }) => {
    if (result.type === 'success') dialogo?.close();
    await update();
  };

  // «hace 3 días» no sirve para una reseña: lo que se quiere saber es cuándo se
  // leyó, y eso es una fecha. Con el año, porque un estante familiar acumula
  // reseñas de hace tres años y «12 de marzo» a secas mentiría por omisión.
  const fechaResena = (d: Date | string) =>
    fecha(d, { day: 'numeric', month: 'long', year: 'numeric' });

  /**
   * Terminar un libro abre el diálogo de reseña, SOLO si todavía no reseñaste.
   *
   * Con reseña puesta no se abre nada: corregir un estado no puede convertirse en
   * que te pregunten de nuevo lo que ya contestaste, y terminar una relectura es
   * justo cuando eso pasaría.
   *
   * Las dos condiciones se leen ANTES de enviar, porque `data.resenaPropia`
   * cambia con el `update()`.
   *
   * Y el diálogo se abre ANTES del `update()`, no después: `update()` es otra
   * vuelta al servidor, y abrir al final dejaba un hueco de varios cientos de
   * milisegundos entre el clic y el modal — tiempo de sobra para que la mano ya
   * estuviera yendo a otro sitio y el diálogo le robara el clic. `result` ya se
   * conoce en ese punto, así que la guarda de «salió bien» no se pierde. La
   * recarga sigue corriendo detrás y la lista de reseñas está al día para cuando
   * el diálogo se cierre.
   *
   * Vive en la pantalla y no en el servidor porque no es un dato, es una
   * cortesía: desde `/lecturas` o desde el lector no hay diálogo que abrir.
   */
  const alMarcarEstado = ({ formData }: { formData: FormData }) => {
    const termina = formData.get('estado') === 'terminado';
    const sinResena = data.resenaPropia === null;

    return async ({ result, update }: { result: { type: string }; update: () => Promise<void> }) => {
      // El diálogo se abre DESPUÉS de refrescar, y el orden importa.
      //
      // Abriéndolo antes queda un diálogo interactivo montado sobre una página
      // que todavía dice el estado viejo: los tres botones de estado siguen
      // mostrando «Leyendo» como el activo. Quien cancele rápido y toque
      // «Leyendo» para corregirse le está pegando al estado ACTIVO, y eso lo
      // QUITA —es la conducta de `puedeApagarDeUnClic`— en vez de volver a
      // ponerlo. La lectura desaparece con su progreso.
      //
      // Se veía como una prueba intermitente de `tu-lectura.spec.ts` y la
      // captura del fallo lo dice con todas las letras: «Estado quitado.» donde
      // debía decir 42 %. No era de la prueba: es la ventana real entre la
      // respuesta del servidor y el redibujado, y cualquier cosa que la
      // ensanche —una máquina cargada, una pestaña de fondo— la abre más.
      //
      // `sinResena` se calcula antes del envío a propósito, así que moverlo acá
      // no cambia a quién se le pregunta.
      await update();
      if (result.type === 'success' && termina && sinResena) abrirDialogo();
    };
  };

  /**
   * Una vuelta, en palabras: «terminado el 3 de marzo de 2025».
   *
   * El porcentaje solo acompaña cuando dice algo — en una lectura abierta o en
   * una abandonada, y solo si alguien lo movió. Un «· 0 %» no informa de nada y
   * en una columna estrecha ocupa el mismo renglón que la fecha.
   */
  const vueltaEnPalabras = (v: (typeof data.vueltas)[number]) => {
    const cuando = v.fin ?? v.inicio;
    const fecha = cuando ? fechaResena(cuando) : null;
    const pct = v.progresoPct > 0 && v.estado !== 'terminado' ? ` · ${v.progresoPct} %` : '';

    if (v.estado === 'terminado') return `terminado${fecha ? ` el ${fecha}` : ''}`;
    if (v.estado === 'abandonado') return `abandonado${fecha ? ` el ${fecha}` : ''}${pct}`;
    return `leyendo${fecha ? ` desde el ${fecha}` : ''}${pct}`;
  };

  // Cuando el servidor contesta, la operación ya pasó: el renglón se cierra.
  $effect(() => {
    if (form) opEj = null;
  });

  // Lo que el servidor tenía cacheado se pinta de entrada, en el HTML. Si
  // `load` avisa que la fila venció —o que no hay—, el refresco se pide UNA
  // vez, ya montada la página.
  //
  // La consulta a Goodreads no puede vivir en `load`: `app.html` trae
  // `data-sveltekit-preload-data="hover"`, y el inicio, `Estante` y
  // `FichaLibro` son grillas de enlaces a `/obra/N`, así que pasar el mouse
  // por encima ejecutaba el `load` de cada tarjeta y con él una petición a un
  // tercero por un libro que nadie abrió.
  //
  // Se guarda junto al obraId en vez de reiniciarse: al navegar a otra obra el
  // `$derived` descarta lo de la anterior sin escribir estado desde un efecto.
  let refrescada = $state<{ obraId: number; datos: typeof data.recepcion } | null>(null);
  const recepcion = $derived(
    refrescada && refrescada.obraId === data.ficha.obraId ? refrescada.datos : data.recepcion
  );

  $effect(() => {
    if (!data.necesitaRefresco) return;
    const obraId = data.ficha.obraId;
    let vigente = true;

    fetch(`/obra/${obraId}/recepcion`)
      .then((r) => (r.ok ? r.json() : null))
      .then((cuerpo) => {
        if (vigente) refrescada = { obraId, datos: cuerpo?.recepcion ?? null };
      })
      // Un fallo no se muestra: la ficha se queda sin bloque, igual que si
      // Goodreads no conociera el libro.
      .catch(() => undefined);

    return () => { vigente = false; };
  });

  /* Tres estados, no cuatro: «Abandonado» salió del control.
     Era la cuarta opción de una rejilla de 2×2 en una columna angosta, y decir
     que se dejó un libro a medias no es una decisión que haya que ofrecer cada
     vez que se abre una ficha — quien deja un libro simplemente no lo marca.
     El valor sigue en el enum de la base y las lecturas abandonadas de antes se
     siguen viendo, valorando y fechando: lo que se saca es la forma de poner
     una nueva, no las que ya existen. */
  const ESTADOS: { valor: string; etiqueta: string }[] = [
    { valor: 'pendiente', etiqueta: m.estado_pendiente() },
    { valor: 'leyendo', etiqueta: m.estado_leyendo() },
    { valor: 'terminado', etiqueta: m.estado_terminado() }
  ];

  // La contratapa habla de la OBRA, no de una edición: lleva la portada, el
  // título y los autores de la principal, y debajo los ejemplares de todas sus
  // ediciones, porque quien abre esto de pie frente al estante pregunta «¿lo
  // tengo y está en casa?», no «¿qué pasa con la edición inglesa?».
  //
  // Ya no hay sellos agregados de obra: cada ejemplar trae los suyos. Con ellos
  // se fueron `todos` y `prestado`, que eran sus únicos consumidores y seguían
  // recorriendo cada ejemplar de cada edición en cada actualización para nada.
  const principal = $derived(data.ficha.ediciones[0]);
  const varias = $derived(data.ficha.ediciones.length > 1);
  const autores = $derived(data.ficha.autores.map((a) => a.nombre).join(', '));

  const rotuloEdicion = (idioma: string) =>
    idioma === 'spa' ? m.obra_edicion_en_espanol()
      : idioma === 'eng' ? m.obra_edicion_en_ingles()
        : m.obra_edicion_en({ idioma: nombreDeIdioma(idioma) });

  // Atribuye la propuesta de `buscarIsbn` a quien contestó. Los cuatro
  // proveedores del escaneo usan estos códigos; cualquiera nuevo cae a una
  // redacción neutra en vez de mostrar el slug interno.
  const NOMBRES_FUENTE: Record<string, string> = {
    'open-library': 'Open Library',
    inventaire: 'Inventaire',
    'google-books': 'Google Books',
    goodreads: 'Goodreads'
  };
  const nombreFuente = (fuente: string) => NOMBRES_FUENTE[fuente] ?? m.obra_la_fuente();
</script>

<svelte:head><title>{data.ficha.titulo} · {page.data.nombreApp}</title></svelte:head>

<!--
  La contratapa: la tapa, y al lado lo que hace falta para reconocer el libro.
  El título va UNA vez —antes estaba como h1 y otra vez como h2 dentro de la
  ficha de edición— y los metadatos en mono, que es la voz del catálogo.
-->
<div class="contratapa panel">
  {#if principal?.tienePortada && !sinPortada.includes(principal.id)}
    <img
      class="portada portada-destacada"
      src="/portada/{principal.id}/288"
      alt="Portada de {principal.titulo}"
      width="120"
      height="180"
      decoding="async"
      onerror={() => (sinPortada = [...sinPortada, principal.id])}
    />
  {:else if principal}
    <Lomo titulo={principal.titulo} autor={autores} paginas={principal.paginas} alto={180} />
  {/if}

  <div class="datos-obra">
    <h1>{data.ficha.titulo}</h1>
    <p class="subtitulo">
      {#each data.ficha.autores as a, i (a.id)}
        <a href="/explorar/autor/{a.id}">{a.nombre}</a>{#if i < data.ficha.autores.length - 1}{', '}{/if}
      {:else}
        Autor desconocido
      {/each}
    </p>

    {#if principal}
      <!-- Cada metadato entra a su lista de Explorar. El «·» es uno de los
           cinco caracteres Unicode que el sistema admite (§7). -->
      <p class="subtitulo dato">
        <a href="/explorar/idioma/{principal.idioma}">{nombreDeIdioma(principal.idioma)}</a>{#if principal.anio}
          · <a href="/explorar/anio/{principal.anio}">{principal.anio}</a>{/if}{#if principal.editorial}
          · <a href="/explorar/editorial/{encodeURIComponent(principal.editorial)}">{principal.editorial}</a>{/if}{#if principal.paginas}
          · {m.obra_paginas_abrev({ n: principal.paginas })}{/if}
      </p>
    {/if}

    <!--
      Los ejemplares viven acá y no doscientos píxeles más abajo. El renglón de
      un ejemplar digital decía los mismos dos sellos que decía esta tarjeta y
      agregaba lo único que uno vino a buscar —«Leer» y «Descargar»—: era la
      misma información escrita dos veces, separada por la sinopsis entera.

      Por eso desapareció también `.sellos-obra`, que estaba acá: los calculaba
      de `todos` los ejemplares, así que con una obra de un ejemplar —el 98,7%
      del catálogo— repetía exactamente los del renglón.

      El rótulo de edición solo aparece cuando hay más de una. Un rótulo que
      dice siempre lo mismo en 1833 de 1835 fichas no informa de nada; en las 2
      que tienen dos ediciones, no rotular sería confuso.
    -->
    {#each data.ficha.ediciones as e (e.id)}
      {#if varias}<Rotulo>{rotuloEdicion(e.idioma)}</Rotulo>{/if}
      <!-- El contador cuenta los que TENÉS. Los dados de baja siguen en la
           lista, apagados y por su historial, pero decir «Ejemplares 2» cuando
           uno se regaló es contar un libro que no está en casa. -->
      {@const vivos = e.ejemplares.filter((x) => !x.retiradoEn)}
      <Rotulo contador={vivos.length}>{m.obra_ejemplares()}</Rotulo>
      {#if e.ejemplares.length === 0}
        <p class="vacio">{m.obra_sin_ejemplares()}</p>
      {:else}
        <!-- Un renglón por ejemplar: qué es, dónde está, y sus operaciones al
             costado. Lo que se abre aparece como UN renglón debajo, y el del
             ejemplar no se reemplaza: hace falta seguir viendo de cuál se
             habla cuando hay tres copias del mismo libro. -->
        <ul class="ops">
          {#each e.ejemplares as ej (ej.id)}
            {@const formatos = ej.formatos ?? []}
            {@const historial = data.historial[ej.id] ?? []}
            <li class="op">
              <span class="cuerpo">
                <span class="sellos-ejemplar">
                  <span class="sello">{ej.tipo === 'fisico' ? m.formato_fisico() : m.formato_ebook()}</span>
                  <!-- Un ejemplar dado de baja no está «disponible» ni «prestado»:
                       ya no está. Y se sigue mostrando, apagado y sin acciones,
                       porque es el que tiene préstamos — esconderlo dejaría
                       «Quién lo tuvo» sin ninguna puerta. -->
                  {#if ej.retiradoEn}
                    <span class="sello">{m.obra_dado_de_baja()}</span>
                  {:else}
                    <span class="sello" class:prestado={ej.estado === 'prestado'}
                      class:disponible={ej.estado !== 'prestado'}
                    >{ej.estado === 'prestado' ? m.ejemplar_prestado() : m.ejemplar_disponible()}</span>
                  {/if}
                </span>
                <!--
                  La nota del ejemplar va acá, y es lo que faltaba.

                  Escanear un ISBN repetido la EXIGE —«Para agregar otra copia,
                  explicá por qué»— así que en una obra con dos copias es
                  justamente el dato que las distingue, y la ficha no lo traía:
                  dos renglones «FÍSICO · DISPONIBLE» idénticos, y prestar uno u
                  otro era cara o cruz.

                  Última de las tres porque es la más larga y la menos repetida:
                  «A Ana» y el estante son de una ojeada, la nota se lee.
                -->
                <!--
                  Y la casa delante del sitio, no en su lugar: «estante 3» solo
                  no dice a dónde ir, porque los nombres de sitio se repiten
                  entre localizaciones. Un ejemplar sin sitio no muestra nada,
                  igual que antes.
                -->
                <span class="subtitulo">
                  {[
                    ej.estado === 'prestado' && ej.prestadoA ? `A ${ej.prestadoA}` : null,
                    [ej.localizacionNombre, ej.sitioNombre].filter(Boolean).join(' · ') || null,
                    ej.notaEjemplar
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>

              <span class="acciones">
                {#if ej.tipo === 'digital'}
                  <!--
                    Leer va primero: con el lector puesto, lo normal que se hace
                    con un ebook es abrirlo, y descargarlo pasó a ser lo otro.
                    Solo aparece si hay un formato que el lector abra — un
                    ejemplar solo-PDF sigue teniendo su descarga y nada más.
                  -->
                  {#if formatoParaLeer(formatos)}
                    <a class="con-icono" href="/leer/{ej.id}"><Icono nombre="libro-abierto" />{m.accion_leer()}</a>
                  {/if}
                  <!-- Los 2004 libros de un solo formato son el caso común, y ahí
                       elegir estorba: enlace directo. El renglón de formatos solo
                       aparece cuando hay algo que elegir. -->
                  {#if formatos.length === 1}
                    <a class="con-icono" href="/ebook/{ej.id}/{formatos[0].formato}">
                      <Icono nombre="descargar" />Descargar {formatos[0].formato} ({etiquetaTamano(formatos[0].bytes)})
                    </a>
                  {:else if formatos.length > 1}
                    <button type="button" class="secundario chico con-icono"
                      class:activo={abiertaEj(ej.id, 'descargar')}
                      onclick={() => abrirEj(ej.id, 'descargar')}
                    ><Icono nombre="descargar" />{m.accion_descargar()}</button>
                  {/if}
                  <!-- Enviar el ebook a una dirección de correo: la misma
                       operación que la descarga, pero el servidor lo manda
                       en vez de que el navegador lo guarde. -->
                  {#if formatos.length > 0}
                    <button type="button" class="secundario chico con-icono"
                      class:activo={abiertaEj(ej.id, 'enviarEmail')}
                      aria-expanded={abiertaEj(ej.id, 'enviarEmail')}
                      aria-controls="enviar-email-{ej.id}"
                      onclick={() => abrirEj(ej.id, 'enviarEmail')}
                    ><Icono nombre="mail" />{m.accion_enviar_email()}</button>
                  {/if}
                  <!--
                    Las marcas van ACÁ y no con las notas, que es donde estaban.
                    Una `marca` exige `formato` y `cfi`: sólo existe dentro del
                    lector, y su enlace entra por él. Es el mismo grupo que
                    «Leer». Una `nota` cuelga de la `lectura` y un libro FÍSICO
                    puede tener notas y jamás marcas: por eso queda aparte.

                    El contador es de ESTE ejemplar, por su propio formato. Antes
                    se pintaba sólo en el que `resumenLectorPorEdicion` elegía
                    por edición, con la excusa de que si no «saldría repetido»:
                    era falso —las marcas se guardan por (edición, formato), así
                    que un segundo ejemplar digital muestra otro número, no el
                    mismo— y dejaba esas marcas sin contador en ninguna pantalla.
                  -->
                  {@const cuantasMarcas = data.marcasDeEjemplar[ej.id] ?? 0}
                  {#if cuantasMarcas > 0}
                    <a class="anotacion con-icono" href="/leer/{ej.id}?ver=marcas"
                      ><Icono nombre="marca" />{m.contador_marcas({ cantidad: cuantasMarcas })}</a>
                  {/if}
                {:else if ej.estado === 'prestado'}
                  <button type="button" class="chico"
                    class:activo={abiertaEj(ej.id, 'devolver')}
                    onclick={() => abrirEj(ej.id, 'devolver')}>{m.accion_devolver()}</button>
                  <button type="button" class="secundario chico"
                    class:activo={abiertaEj(ej.id, 'pasar')}
                    onclick={() => abrirEj(ej.id, 'pasar')}>{m.accion_pasar()}</button>
                {:else if !ej.retiradoEn}
                  <button type="button" class="secundario chico"
                    class:activo={abiertaEj(ej.id, 'prestar')}
                    onclick={() => abrirEj(ej.id, 'prestar')}>{m.accion_prestar()}</button>
                  <button type="button" class="secundario chico"
                    class:activo={abiertaEj(ej.id, 'mover')}
                    onclick={() => abrirEj(ej.id, 'mover')}>{m.accion_mover()}</button>
                  <!--
                    Dar de baja: el libro que se regaló, se perdió o se rompió.
                    Sólo para físicos —un ebook vuelve en el próximo sync de
                    Calibre— y nunca sobre uno prestado ni ya retirado.

                    Abre un panel en vez de borrar de un toque, como el resto de
                    las operaciones de este renglón: es la única irreversible que
                    hay acá.
                  -->
                  <button type="button" class="secundario chico"
                    class:activo={abiertaEj(ej.id, 'baja')}
                    onclick={() => abrirEj(ej.id, 'baja')}>{m.accion_dar_de_baja()}</button>
                {/if}

                <!--
                  El registro de este ejemplar. El dato ya estaba en la base
                  —devolver escribe una fecha y no borra nada— y ninguna pantalla
                  lo mostraba. Cerrado: interesa cuando alguien pregunta «¿quién
                  lo tuvo?», no cada vez que se abre la ficha.
                -->
                {#if historial.length > 0}
                  <button type="button" class="secundario chico"
                    class:activo={abiertaEj(ej.id, 'historial')}
                    onclick={() => abrirEj(ej.id, 'historial')}
                  >{m.obra_quien_lo_tuvo_n({ cuantos: historial.length })}</button>
                {/if}
              </span>
            </li>

            {#if abiertaEj(ej.id, 'descargar')}
              <li class="op">
                <span class="rotulo-op">{m.obra_campo_formato()}</span>
                <span class="cuerpo">
                  <ul class="lista-simple">
                    {#each formatos as f (f.formato)}
                      <li>
                        <a href="/ebook/{ej.id}/{f.formato}">
                          {f.formato} ({etiquetaTamano(f.bytes)})
                        </a>
                      </li>
                    {/each}
                  </ul>
                </span>
              </li>
            {/if}

            {#if abiertaEj(ej.id, 'enviarEmail')}
              <li class="op" id="enviar-email-{ej.id}">
                <label class="rotulo-op" for="destinatario-{ej.id}">{m.obra_enviar_email_destinatario()}</label>
                <form method="POST" action="?/enviarEmail" class="en-linea envio-email" use:enhance>
                  <input type="hidden" name="ejemplarId" value={ej.id} />
                  <input
                    id="destinatario-{ej.id}"
                    name="destinatario"
                    type="email"
                    required
                    value={data.destinatarioEmail}
                    autocomplete="email"
                    placeholder="nombre@ejemplo.com"
                    aria-describedby="ayuda-email-{ej.id}"
                  />
                  {#if formatos.length > 1}
                    <select name="formato" aria-label={m.obra_enviar_email_formato()}>
                      {#each formatos as f (f.formato)}
                        <option value={f.formato}>{f.formato} ({etiquetaTamano(f.bytes)})</option>
                      {/each}
                    </select>
                  {:else}
                    <input type="hidden" name="formato" value={formatos[0].formato} />
                  {/if}
                  <button type="submit">{m.obra_enviar_email_confirmar()}</button>
                </form>
                <p class="ayuda" id="ayuda-email-{ej.id}">{m.obra_enviar_email_ayuda()}</p>
                <p class="ayuda"><a href="/ayuda#correo-ebooks">{m.ayuda_ver_guia_correo()}</a></p>
              </li>
            {/if}

            {#if abiertaEj(ej.id, 'devolver')}
              <li class="op">
                <span class="rotulo-op">{m.accion_devolver()}</span>
                <span class="cuerpo">
                  <span class="subtitulo">
                    {m.obra_devolver_ayuda()}
                  </span>
                </span>
                <span class="acciones">
                  <form method="POST" action="?/devolver" use:enhance>
                    <input type="hidden" name="ejemplarId" value={ej.id} />
                    <button type="submit" class="chico">{m.obra_devolver_confirmar()}</button>
                  </form>
                  <button type="button" class="secundario chico" onclick={() => (opEj = null)}>{m.accion_cancelar()}</button>
                </span>
              </li>
            {/if}

            {#if abiertaEj(ej.id, 'prestar')}
              <li class="op">
                <!--
                  Todo en una fila que envuelve, no cuatro campos apilados: el
                  formulario ocupaba media pantalla para pedir tres cosas, dos
                  de ellas alternativas entre sí.

                  El desplegable y el campo de texto SON alternativas, y eso se
                  dice una vez —en el `—` del desplegable y en el placeholder—
                  en vez de una etiqueta y una ayuda por cada uno.
                -->
                <label class="rotulo-op" for="destino-{ej.id}">{m.obra_a_quien()}</label>
                <form method="POST" action="?/prestar" class="en-linea" use:enhance>
                  <input type="hidden" name="ejemplarId" value={ej.id} />
                  <select id="destino-{ej.id}" name="destinoUsuarioId">
                    <option value="">{m.obra_otra_persona()}</option>
                    {#each data.miembros as miembro (miembro.id)}
                      <option value={miembro.id}>{miembro.nombre}</option>
                    {/each}
                  </select>
                  <!-- `aria-label` y no solo `placeholder`: un placeholder no es un nombre
                       accesible, y desaparece al escribir. -->
                  <input
                    name="destinoTexto"
                    type="text"
                    placeholder={m.obra_o_un_nombre()}
                    aria-label={m.obra_escribi_un_nombre()}
                  />
                  <input
                    name="nota"
                    type="text"
                    placeholder={m.obra_nota_opcional()}
                    aria-label={m.obra_nota_opcional()}
                  />
                  <button type="submit" class="chico">{m.obra_confirmar_prestamo()}</button>
                </form>
              </li>
            {/if}

            {#if abiertaEj(ej.id, 'mover')}
              <li class="op">
                <label class="rotulo-op" for="sitio-{ej.id}">{m.obra_nuevo_sitio()}</label>
                {#if data.sitios.length === 0}
                  <!-- Sin sitios el desplegable quedaba vacío pero `required`:
                       el formulario no se podía enviar y no había ninguna pista
                       de por qué. -->
                  <span class="cuerpo">
                    <span class="vacio">
                      {m.obra_sin_sitios()}
                      <a href="/sitios">{m.obra_crear_primer_sitio()}</a> {m.obra_y_volve()}
                    </span>
                  </span>
                {:else}
                  <form method="POST" action="?/mover" class="en-linea" use:enhance>
                    <input type="hidden" name="ejemplarId" value={ej.id} />
                    <!--
                      Se ofrecen los sitios de TODAS las localizaciones: un libro
                      se lleva a la oficina y ahí se queda, y antes eso no se
                      podía decir. Agrupados con `<optgroup>` porque «estante 3»
                      se repite entre casas y sin el grupo no se sabe cuál es
                      cuál. Un solo grupo por localización: la consulta ya viene
                      ordenada por localización, así que basta con abrir uno
                      nuevo cuando cambia.
                    -->
                    <select id="sitio-{ej.id}" name="sitioId" required>
                      {#each porLocalizacion(data.sitios) as grupo (grupo.id)}
                        <optgroup label={grupo.nombre}>
                          {#each grupo.dentro as s (s.id)}
                            <option value={s.id}>{s.nombre}</option>
                          {/each}
                        </optgroup>
                      {/each}
                    </select>
                    <button type="submit" class="chico">{m.accion_mover()}</button>
                  </form>
                {/if}
              </li>
            {/if}

            {#if abiertaEj(ej.id, 'pasar')}
              <li class="op">
                <label class="rotulo-op" for="pasa-{ej.id}">{m.obra_ahora_lo_tiene()}</label>
                <form method="POST" action="?/traspasar" class="en-linea" use:enhance>
                  <input type="hidden" name="ejemplarId" value={ej.id} />
                  <select id="pasa-{ej.id}" name="destinoUsuarioId">
                    <option value="">{m.obra_otra_persona()}</option>
                    {#each data.miembros as miembro (miembro.id)}
                      <option value={miembro.id}>{miembro.nombre}</option>
                    {/each}
                  </select>
                  <!-- `aria-label` y no solo `placeholder`: un placeholder no es un nombre
                       accesible, y desaparece al escribir. -->
                  <input
                    name="destinoTexto"
                    type="text"
                    placeholder={m.obra_o_un_nombre()}
                    aria-label={m.obra_escribi_un_nombre()}
                  />
                  <input
                    name="nota"
                    type="text"
                    placeholder={m.obra_nota_opcional()}
                    aria-label={m.obra_nota_opcional()}
                  />
                  <button type="submit" class="chico">{m.obra_anotar_cambio()}</button>
                </form>
                <p class="ayuda">
                  {m.obra_pasar_ayuda()}
                </p>
              </li>
            {/if}

            <!--
              La baja dice ANTES qué va a pasar, porque no siempre es lo mismo y
              no lo elige quien aprieta: sin préstamos la fila se borra, y con
              préstamos se retira para no llevarse por delante quién lo tuvo, que
              es un hecho de otras personas. Decirlo después sería una sorpresa.
            -->
            {#if abiertaEj(ej.id, 'baja')}
              <li class="op">
                <span class="rotulo-op">{m.accion_dar_de_baja()}</span>
                <span class="cuerpo">
                  <p class="ayuda">
                    {#if historial.length > 0}
                      Este ejemplar se prestó {historial.length === 1
                        ? m.obra_prestado_una_vez()
                        : m.obra_prestado_veces({ cuantas: historial.length })}, así que no se borra: queda
                      dado de baja y su registro de quién lo tuvo se conserva. Deja de
                      contar como ejemplar, sale de su sitio y no se puede prestar.
                    {:else}
                      Nunca se prestó, así que se borra del todo. No se puede deshacer.
                    {/if}
                  </p>
                  <form method="POST" action="?/darDeBaja" class="en-linea" use:enhance>
                    <input type="hidden" name="ejemplarId" value={ej.id} />
                    <button type="submit" class="chico peligro">
                      {historial.length > 0 ? m.obra_baja_darlo() : m.obra_baja_borrarlo()}
                    </button>
                    <button type="button" class="secundario chico"
                      onclick={() => abrirEj(ej.id, 'baja')}>{m.accion_cancelar()}</button>
                  </form>
                </span>
              </li>
            {/if}

            {#if abiertaEj(ej.id, 'historial')}
              <li class="op">
                <span class="rotulo-op">{m.obra_quien_lo_tuvo()}</span>
                <span class="cuerpo">
                  <ul class="lista-simple">
                    {#each historial as h (h.prestamoId)}
                      <li>
                        <span class="subtitulo">
                          {h.aUsuario ?? h.aTexto}{#if h.traspaso} · se lo pasaron{/if}
                        </span>
                        <Antiguedad desde={h.desde} hasta={h.hasta} />
                        {#if h.nota}<span class="subtitulo">«{h.nota}»</span>{/if}

                        <!-- Borrar un eslabón del historial: para el error de
                             carga. Es lo único acá que destruye una fila, y por
                             eso se queda plegado detrás de su propio aviso. -->
                        <details>
                          <summary>{m.obra_borrar_etapa()}</summary>
                          <p class="subtitulo">
                            {m.obra_borrar_etapa_ayuda()}
                          </p>
                          <form method="POST" action="?/borrarPrestamo" use:enhance>
                            <input type="hidden" name="prestamoId" value={h.prestamoId} />
                            <button type="submit" class="peligro chico">{m.accion_borrar()}</button>
                          </form>
                        </details>
                      </li>
                    {/each}
                  </ul>
                </span>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}

      <!--
        Un enlace con contador, no la sección entera: el formulario de nota
        lleva textarea, página y selector de visibilidad, y meterlo acá
        convertiría la tarjeta que identifica el libro en otra cosa.

        SOLO las notas. Las marcas se fueron arriba, al renglón del ejemplar,
        junto a «Leer»: viven dentro del lector y se llega a ellas por él. Una
        nota no —cuelga de la `lectura`, y un libro físico puede tener notas sin
        poder tener jamás una marca. Estaban juntas y no son lo mismo.

        El contador va agregado, siguiendo a `2bd13af`; en cero no se dibuja.
      -->
      {@const cuantasNotas = data.notas[e.id]?.length ?? 0}
      {#if cuantasNotas > 0}
        <p class="anotaciones">
          <a class="anotacion con-icono" href="#notas-{e.id}"
            ><Icono nombre="nota" />{m.contador_notas({ cantidad: cuantasNotas })}</a>
        </p>
      {/if}
    {/each}
  </div>
</div>

<!-- El error de la búsqueda por ISBN se muestra junto a su propio control, no
     acá: repetirlo en la cabecera lo diría dos veces en pantallas distintas. -->
{#if form?.error && !('desde' in form && form.desde === 'isbn')}
  <p class="error">{form.error}</p>
{/if}
{#if form?.enviado}
  <Aviso clave={form}>{m.obra_enviado()}</Aviso>
{/if}

<!--
  La sinopsis se topa en la MEDIDA DE LECTURA (38rem) porque un párrafo de 76rem
  es un defecto: el ojo pierde el renglón al volver. Lo que estaba mal no era el
  tope, era que el espacio al costado quedaba VACÍO — ahora lo ocupa lo que se
  decide sobre el libro.

  Nombres por contenido y no por posición: `.sobre-la-obra` es lo que se lee del
  libro —sinopsis, etiquetas, cómo lo recibieron— y `.tu-lectura` es la relación
  de esta persona con él. Reemplazan a `.dos-columnas` / `.principal` /
  `.lateral`, que decían dónde caía cada cosa y no qué era.

  Dirección normal, NO `row-reverse`: al envolverse, `.tu-lectura` cae DEBAJO de
  la sinopsis. Es un cambio de criterio respecto de la versión anterior, que la ponía arriba
  en un teléfono para tener el estado de lectura a mano; ahora primero se lee de
  qué va el libro y después se decide sobre él.
-->
<div class="obra-y-lectura">
  <div class="sobre-la-obra">
{#if principal?.sinopsis}<p class="sinopsis">{principal.sinopsis}</p>{/if}

{#if principal?.etiquetas.length}
  <!-- Las etiquetas vienen crudas de Calibre: no hay entidad «género» todavía,
       así que acá conviven «Novela» con «Verificados» y `prose_contemporary`. -->
  <p class="etiquetas">
    {#each principal.etiquetas as t (t.id)}
      <a class="sello" href="/explorar/etiqueta/{t.id}">{t.nombre}</a>
    {/each}
  </p>
{/if}

<!--
  Datos de Goodreads, cacheados 30 días. Lo cacheado llega en `data` y se
  pinta en el servidor; si la fila venció o no existe, `load` lo dice con
  `necesitaRefresco` y se pide al montar. La consulta NO puede vivir en `load`:
  `data-sveltekit-preload-data="hover"` lo ejecuta con solo pasar el mouse por
  una grilla de portadas.

  Sin estados de carga ni de error a la vista: si Goodreads no contesta o no
  conoce el libro, acá no aparece nada y la ficha se ve igual que antes de que
  existiera esta función.
-->
{#if recepcion}
  <section class="recepcion">
    <!-- El rótulo lleva el enlace a la página pública del libro: es la salida
         para todo lo que Goodreads tiene y acá no se muestra —las reseñas
         escritas, las ediciones, las listas—. Sale del `legacyId`, así que
         apunta al libro que se emparejó y no a una búsqueda. -->
    <Rotulo accionHref={recepcion.enlace} accionTexto={m.obra_ver_en_goodreads()} accionExterna>{m.obra_en_goodreads()}</Rotulo>

    {#if recepcion.valoracion !== null}
      <p class="valoracion">
        <strong>{decimal(recepcion.valoracion, 2)}</strong>
        <!-- Con `join` y no con un `{#if}` suelto: Svelte recorta el espacio del
             principio de un bloque condicional y el punto medio quedaba pegado
             a la palabra («valoraciones· 1.520 reseñas»). Es la misma trampa
             que ya se documentó en la línea de metadatos del perfil. -->
        <span class="dato">
          {[
            m.obra_de_n_valoraciones({ n: cifra(recepcion.valoraciones) }),
            recepcion.resenas > 0
              ? m.obra_n_resenas_goodreads({ cantidad: recepcion.resenas, texto: cifra(recepcion.resenas) })
              : null
          ].filter(Boolean).join(' · ')}
        </span>
      </p>
    {:else}
      <p class="dato">{m.obra_sin_valoraciones()}</p>
    {/if}

    <!-- Cómo se reparten esas valoraciones. Debajo del promedio porque es su
         desglose: el 4,02 de arriba es la misma cifra vista de otra manera. -->
    {#if recepcion.distribucion}
      <DesglosePuntuaciones distribucion={recepcion.distribucion} />
    {/if}

    <!-- Serie y páginas en un renglón: son los dos datos de catálogo que
         Goodreads sabe y nosotros no siempre. Las páginas son las de SU
         edición, que puede no ser la nuestra, y por eso viven acá dentro y
         nunca completan `edicion.paginas`. -->
    {#if recepcion.serieTitulo || recepcion.paginas}
      <p class="dato">
        {[
          recepcion.serieTitulo
            ? recepcion.seriePosicion
              ? m.obra_serie_pos({ titulo: recepcion.serieTitulo, n: recepcion.seriePosicion })
              : m.obra_serie({ titulo: recepcion.serieTitulo })
            : null,
          recepcion.paginas ? m.obra_paginas_abrev({ n: recepcion.paginas }) : null
        ].filter(Boolean).join(' · ')}
      </p>
    {/if}

    <!-- La descripción va sin etiqueta de atribución: el rótulo de arriba ya
         dice de quién es. Llega en texto plano —se limpia al guardar— y se
         pinta con la misma clase que la sinopsis, porque es lo mismo: prosa
         que cuenta de qué va el libro, en su medida de lectura. -->
    {#if recepcion.descripcion}
      <p class="descripcion-goodreads">{recepcion.descripcion}</p>
    {/if}

    {#if recepcion.generos.length}
      <p class="etiquetas">
        {#each recepcion.generos as g (g)}<span class="sello">{g}</span>{/each}
      </p>
    {/if}
  </section>
{/if}

<!--
  Las reseñas de la casa, JUSTO DEBAJO de Goodreads y no en otro sitio: la
  comparación entre lo que opinan doscientos mil desconocidos y lo que opinan
  las cinco personas que viven acá es lo interesante de tenerlas cerca. Lo que
  no se hace nunca es mezclarlas en un promedio: `goodreads_obra` es la
  población de Goodreads y `resena` es esta casa, y son dos cosas.

  Es la sección a la que llevan las estrellas de TODAS las fichas del sistema,
  de ahí el `id` — el ancla `#resenas` es parte de la interfaz.
-->
<section class="resenas" id="resenas">
  <Rotulo contador={data.resenas.length}>{m.obra_resenas()}</Rotulo>

  {#if data.promedio}
    <p class="valoracion">
      <Estrellas
        valor={data.promedio.media}
        tamano="control"
        etiqueta={m.obra_puntaje_casa({ media: decimal(data.promedio.media) })}
      />
      <strong>{decimal(data.promedio.media)}</strong>
      <span class="dato">
        {m.obra_de_n_resenas({
          cuantas: m.ficha_resenas({ cantidad: data.promedio.cuantas })
        })}
      </span>
    </p>
  {/if}

  <!--
    El control. Las cinco estrellas de acá son TUYAS —no el promedio de arriba— y
    clickearlas abre el diálogo con esa selección puesta. Es el único sitio del
    producto donde las estrellas son un control y no un dato: en las fichas
    informan y llevan hasta acá.
  -->
  <div class="mi-puntaje">
    <Estrellas
      valor={data.resenaPropia?.puntaje ?? null}
      interactivo
      tamano="control"
      onelegir={abrirDialogo}
    />
    <span class="dato">
      {data.resenaPropia ? m.obra_tu_resena_corregir() : m.obra_que_te_parecio()}
    </span>
  </div>

  {#if form && 'resenaGuardada' in form && form.resenaGuardada}
    <Aviso clave={form}>{m.obra_resena_guardada()}</Aviso>
  {/if}
  {#if form && 'resenaBorrada' in form && form.resenaBorrada}
    <Aviso clave={form}>{m.obra_resena_borrada()}</Aviso>
  {/if}

  {#if data.resenas.length === 0}
    <p class="vacio">{m.obra_sin_resenas()}</p>
  {:else}
    <ul class="lista-simple">
      {#each data.resenas as r (r.usuarioId)}
        <li class="resena">
          <Avatar nombre={r.nombre} usuarioId={r.usuarioId} avatar={r.avatar} tamano="fila" />
          <div class="cuerpo-resena">
            <p class="firma">
              <strong>{r.nombre}</strong>
              <Estrellas valor={r.puntaje} etiqueta="{r.puntaje} de 5" />
              <span class="dato">{fechaResena(r.actualizada)}</span>
            </p>
            <!-- Sin texto la reseña es solo el puntaje, y eso ya lo dicen las
                 estrellas del renglón de arriba: no se dibuja un hueco vacío. -->
            {#if r.texto}<p class="texto-resena">{r.texto}</p>{/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<!--
  El diálogo. `<dialog>` nativo con `showModal()` — el primero del proyecto — y no
  un div con `position: fixed`: el navegador ya sabe atrapar el foco dentro, cerrar
  con Escape y apagar el resto de la página para los lectores de pantalla, y las
  tres cosas escritas a mano son tres cosas que se rompen.

  El formulario es real y va por POST con `use:enhance`, como los otros setenta y
  dos del producto. Sin JavaScript el diálogo no se abre —igual que el lector web—
  pero lo que se envía es un formulario y no una llamada inventada.
-->
<dialog bind:this={dialogo} class="dialogo-resena" onclose={() => (borrando = false)}>
  <form method="POST" action="?/puntuar" use:enhance={alGuardar}>
    <h2>{m.obra_tu_resena()}</h2>
    <p class="subtitulo">{data.ficha.titulo}</p>

    <!-- Las estrellas otra vez, editables: el clic de afuera abrió el diálogo con
         una selección, y errarle a la cuarta no debería obligar a cerrar y volver
         a empezar. El `<input hidden>` es lo que viaja. -->
    <Estrellas valor={puntaje} interactivo tamano="control" onelegir={(n) => (puntaje = n)} />
    <input type="hidden" name="puntaje" value={puntaje} />

    <!-- «Tu reseña» y no «Por qué»: ese rótulo ya es el del motivo de una
         recomendación dirigida, y las dos cosas conviven en esta página. Dos
         campos que se llaman igual en la misma pantalla son dos campos que se
         confunden, y la primera en tropezar fue la suite E2E. -->
    <label for="texto-resena">{m.obra_tu_resena_opcional()}</label>
    <textarea
      id="texto-resena"
      name="texto"
      rows="5"
      maxlength={TEXTO_MAX}
      bind:this={campoTexto}
      bind:value={texto}
      placeholder={m.obra_resena_placeholder()}
    ></textarea>
    <!-- El contador aparece cerca del final y no siempre: a los 40 caracteres
         de 500 no informa nada y es ruido al lado del cuadro. -->
    {#if texto.length > TEXTO_MAX - 100}
      <p class="dato">Quedan {TEXTO_MAX - texto.length} caracteres.</p>
    {/if}

    <div class="botones-resena">
      <!--
        Iconos sin palabra, con la palabra en el `aria-label` del BOTÓN. Es la
        excepción que `Icono.svelte` documenta: el icono nunca se rotula a sí
        mismo, se rotula el control que lo lleva.
      -->
      <button
        type="button"
        class="secundario icono"
        aria-label={m.accion_cancelar()}
        title={m.accion_cancelar()}
        onclick={() => dialogo?.close()}
      ><Icono nombre="equis" /></button>

      {#if data.resenaPropia}
        <!--
          Borrar es el deshacer de una estrella puesta por error, y no existiría
          sin este botón: el puntaje es NOT NULL con CHECK de 1 a 5, así que «no
          opiné» es la ausencia de fila y no un cero.

          Pide confirmación en el sitio en vez de un `confirm()`: los diálogos
          nativos del navegador bloquean todo, y además este ya es un diálogo.
        -->
        {#if borrando}
          <button
            type="submit"
            formaction="?/borrarResena"
            class="peligro"
            onclick={() => dialogo?.close()}
          >{m.obra_borrar_mi_resena()}</button>
        {:else}
          <button
            type="button"
            class="secundario icono"
            aria-label={m.obra_borrar_mi_resena()}
            title={m.obra_borrar_mi_resena()}
            onclick={() => (borrando = true)}
          ><Icono nombre="papelera" /></button>
        {/if}
      {/if}

      <button
        type="submit"
        class="icono"
        aria-label={m.accion_guardar()}
        title={puntaje === 0 ? m.obra_elegi_estrella() : m.accion_guardar()}
        disabled={puntaje === 0}
      ><Icono nombre="check" /></button>
    </div>
  </form>
</dialog>

<!--
  Los ejemplares, las notas y la ficha son lo que se LEE del libro, así que van en
  la columna principal y no a ancho completo. A 76rem, un renglón de ejemplar
  ponía los botones de Prestar y Mover a un palmo de los sellos que describen la
  copia, y el costado —donde se decide sobre el libro— quedaba vacío de la mitad
  para abajo. Es lo que pide el diseño.
-->
  {#each data.ficha.ediciones as e, i (e.id)}
    <section class="edicion">
      {#if varias}
        <Rotulo>{rotuloEdicion(e.idioma)}</Rotulo>
        <p class="subtitulo dato">
          {[e.anio, e.editorial, e.paginas ? m.obra_paginas_abrev({ n: e.paginas }) : null]
            .filter(Boolean).join(' · ')}
        </p>
        {#if i > 0 && e.sinopsis}<p class="sinopsis">{e.sinopsis}</p>{/if}
      {/if}

      <!--
        La ficha MÍNIMA se ofrece a sí misma. Una edición con
        `fuente_metadatos = 'scan-sin-metadata'` es un libro que se escaneó y del que
        ningún proveedor tenía datos: el título ES el ISBN, no hay autor ni sinopsis.
        Quedaba esperando al cron de la noche sin ninguna señal en pantalla.

        Va acá, en el bloque de la edición concreta, y no arriba en la contratapa:
        los datos son de la edición, y una obra puede tener una mínima y otra
        completa.
      -->
      {#if e.fuenteMetadatos === 'scan-sin-metadata'}
        <div class="ficha-minima">
          <p class="subtitulo">
            Esta edición se cargó escaneando el código de barras y ningún proveedor
            tenía sus datos: el título que ves es el ISBN.
            {#if e.isbn13}Se puede volver a buscar ahora.{:else}Sin ISBN no hay dónde buscar.{/if}
          </p>
          {#if e.isbn13}
            <form method="POST" action="?/enriquecer" use:enhance>
              <input type="hidden" name="edicionId" value={e.id} />
              <button type="submit" class="secundario">{m.obra_buscar_los_datos()}</button>
            </form>
          {/if}
        </div>
      {/if}

      {#if form && 'enriquecida' in form && form.enriquecida}
        <Aviso clave={form}>{m.obra_datos_encontrados()}</Aviso>
      {/if}

      <!-- El destino del «N notas» de la tarjeta. Va como elemento propio y no
           como atributo del rótulo porque `Rotulo` no expone `id`. -->
      <div id="notas-{e.id}"></div>
      <Rotulo contador={data.notas[e.id]?.length ?? 0}>{m.obra_notas()}</Rotulo>
      {#if data.notas[e.id]?.length}
        <ul class="lista-simple">
          {#each data.notas[e.id] ?? [] as n (n.id)}
            <li class="tarjeta nota">
              <p class="texto-nota">{n.texto}</p>
              <span class="sello">{n.visibilidad === 'familia' ? m.obra_nota_familia() : m.obra_nota_privada()}</span>
              {#if n.pagina}<span class="sello">{m.obra_nota_pagina({ n: n.pagina })}</span>{/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="vacio">{m.obra_sin_notas()}</p>
      {/if}

      <!-- Las notas que ya existen van arriba porque leerlas es lo frecuente;
           escribir una es lo ocasional, y abierto el textarea se comía media
           pantalla de teléfono. -->
      {#if data.edicion[e.id]?.editable}
        <Rotulo>
          Ficha
          {#snippet accion()}
            <button type="button" class="enlace-accion"
              onclick={() => (editandoFicha = editandoFicha === e.id ? null : e.id)}
            >{editandoFicha === e.id ? m.accion_cerrar() : m.obra_editar_ficha()}</button>
          {/snippet}
        </Rotulo>

        <!-- Cerrada, la ficha bibliográfica es UNA línea en la voz del catálogo.
             Los nueve campos se editan una vez en la vida del libro —o ninguna,
             si vino de Calibre— y abiertos ocupaban más alto que todo el resto
             de la pantalla junto. -->
        {#if editandoFicha !== e.id}
          <p class="subtitulo dato">
            {[e.editorial, e.anio, e.paginas ? m.obra_paginas_abrev({ n: e.paginas }) : null, e.idioma,
              e.isbn13 ? `ISBN ${e.isbn13}` : null].filter(Boolean).join(' · ')}
          </p>
        {/if}

        {#if data.edicion[e.id].respaldadaPorCalibre}
          <!-- No es una advertencia decorativa: `aporta()` en sync.ts pisa un
               valor guardado cuando Calibre trae otro distinto. Editar sin
               decirlo sería prometer algo que la próxima sincronización
               deshace en silencio. -->
          <p class="aviso-sync">
            {m.obra_aviso_calibre()}
          </p>
        {/if}


        {#if editandoFicha === e.id}
          <!-- La búsqueda va PRIMERO y el resultado justo debajo: antes se
               buscaba al final del desplegable y la propuesta aparecía
               encima de él, a setecientos píxeles, fuera de la vista. Pulsar
               y que no pase nada donde estás mirando es lo mismo que estar
               roto. Además es el orden en que se usa: probar el ISBN y, si
               no da, corregir a mano. -->
          <!-- El ISBN se puede escribir acá sin guardarlo antes: las fichas
               que más necesitan esto son las que el escaneo dejó sin
               metadatos, y a veces todavía no lo tienen. -->
          <form method="POST" action="?/buscarIsbn" class="en-linea" use:enhance>
            <input type="hidden" name="edicionId" value={e.id} />
            <label for="isbn-buscar-{e.id}">ISBN</label>
            <input id="isbn-buscar-{e.id}" name="isbn" class="dato" type="text"
              value={e.isbn13 ?? ''} placeholder="978…" />
            <button type="submit" class="secundario">{m.obra_buscar_datos()}</button>
          </form>

          {#if form?.error && 'desde' in form && form.desde === 'isbn'}
            <p class="error">{form.error}</p>
          {/if}

          {#if form?.propuesta && form.propuesta.edicionId === e.id}
            <!-- Lo que el proveedor propone, antes de escribir nada. -->
            <div class="propuesta">
              <p class="subtitulo dato">
                {nombreFuente(form.propuesta.datos.libro.fuente)} dice, para el ISBN {form.propuesta.isbn}:
              </p>
              <dl>
                <dt>{m.obra_campo_titulo()}</dt><dd>{form.propuesta.datos.libro.titulo}</dd>
                <dt>{m.obra_campo_autores()}</dt><dd>{form.propuesta.datos.libro.autores.join(', ') || '—'}</dd>
                <dt>{m.obra_campo_editorial()}</dt><dd>{form.propuesta.datos.libro.editorial ?? '—'}</dd>
                <dt>{m.obra_campo_anio()}</dt><dd>{form.propuesta.datos.libro.anio ?? '—'}</dd>
                <dt>{m.obra_campo_paginas()}</dt><dd>{form.propuesta.datos.libro.paginas ?? '—'}</dd>
                <dt>{m.obra_campo_portada()}</dt><dd>{form.propuesta.datos.portadaUrl ? 'sí' : m.obra_no_trae()}</dd>
              </dl>
              <form method="POST" action="?/aplicarIsbn" class="en-linea" use:enhance>
                <input type="hidden" name="edicionId" value={e.id} />
                <input type="hidden" name="serializado" value={form.propuesta.serializado} />
                <input type="hidden" name="isbn" value={form.propuesta.isbn} />
                <button type="submit">{m.obra_reemplazar_datos()}</button>
              </form>
            </div>
          {/if}

          <hr class="separador" />

          <form method="POST" action="?/editarFicha" use:enhance>
            <input type="hidden" name="edicionId" value={e.id} />
            <div class="campo">
              <label for="titulo-{e.id}">{m.obra_campo_titulo()}</label>
              <input id="titulo-{e.id}" name="titulo" type="text" value={e.titulo} required />
            </div>
            <div class="campo">
              <label for="autores-{e.id}">{m.obra_campo_autores()}</label>
              <input id="autores-{e.id}" name="autores" type="text"
                value={data.ficha.autores.map((a) => a.nombre).join(', ')} />
              <span class="subtitulo">{m.obra_autores_ayuda()}</span>
            </div>
            <div class="campo">
              <label for="editorial-{e.id}">{m.obra_campo_editorial()}</label>
              <input id="editorial-{e.id}" name="editorial" type="text" value={e.editorial ?? ''} />
            </div>
            <div class="campo">
              <label for="anio-{e.id}">{m.obra_campo_anio()}</label>
              <input id="anio-{e.id}" name="anio" class="dato" type="number" value={e.anio ?? ''} />
            </div>
            <div class="campo">
              <label for="paginas-{e.id}">{m.obra_campo_paginas()}</label>
              <input id="paginas-{e.id}" name="paginas" class="dato" type="number" value={e.paginas ?? ''} />
            </div>
            <div class="campo">
              <label for="isbn-{e.id}">ISBN</label>
              <input id="isbn-{e.id}" name="isbn" class="dato" type="text" value={e.isbn13 ?? ''} />
            </div>
            <div class="campo">
              <label for="idioma-edicion-{e.id}">{m.obra_campo_idioma()}</label>
              <input id="idioma-edicion-{e.id}" name="idioma" class="dato" type="text"
                value={e.idioma} maxlength="3" />
              <span class="subtitulo">{m.obra_idioma_ayuda()}</span>
            </div>
            <div class="campo">
              <label for="sinopsis-{e.id}">{m.obra_campo_sinopsis()}</label>
              <textarea id="sinopsis-{e.id}" name="sinopsis">{e.sinopsis ?? ''}</textarea>
            </div>
            <button type="submit">{m.obra_guardar_ficha()}</button>
          </form>

          <hr class="separador" />

          <!-- Los datos del proveedor no se aplican de una: primero se ven. -->

          <form method="POST" action="?/portadaPropia" enctype="multipart/form-data" use:enhance>
            <input type="hidden" name="edicionId" value={e.id} />
            <div class="campo">
              <label for="portada-{e.id}">{m.obra_campo_portada()}</label>
              <input id="portada-{e.id}" name="portada" type="file" accept="image/*" />
              <span class="subtitulo">
                {m.obra_portada_ayuda()}
              </span>
            </div>
            <button type="submit" class="secundario">{m.obra_subir_portada()}</button>
          </form>
        {/if}
      {/if}

      <details>
        <summary>{m.obra_anotar_algo()}</summary>
        <form method="POST" action="?/nota" use:enhance>
          <input type="hidden" name="edicionId" value={e.id} />
          <div class="campo">
            <label for="texto-nota-{e.id}">{m.obra_nueva_nota()}</label>
            <textarea id="texto-nota-{e.id}" name="texto" required></textarea>
          </div>
          <div class="campo">
            <label for="visibilidad-{e.id}">{m.obra_quien_la_ve()}</label>
            <select id="visibilidad-{e.id}" name="visibilidad">
              <option value="privada">{m.obra_solo_yo()}</option>
              <option value="familia">{m.obra_toda_la_familia()}</option>
            </select>
          </div>
          <button type="submit">{m.obra_guardar_nota()}</button>
        </form>
      </details>
    </section>
  {/each}
  </div>

  <aside class="tu-lectura">
    <Rotulo>{m.obra_tu_lectura()}</Rotulo>
    {#each data.ficha.ediciones as e (e.id)}
      <!-- Mi lectura de esta edición y qué se perdería al quitarla. Van acá arriba
           porque `{@const}` tiene que ser hijo directo de un bloque, no de un `<div>`.
           Las notas propias se cuentan por `lecturaId`: `notasVisibles` trae las de
           toda la familia, y las que se van con la lectura son solo las de esta. -->
      {@const mia = data.lecturas[e.id]}
      {@const misNotas = mia ? (data.notas[e.id] ?? []).filter((n) => n.lecturaId === mia.id).length : 0}
      <!-- La valoración salió de la cuenta: vive en `resena`, que cuelga de la
           obra y no de esta lectura, así que quitar el estado ya no se la lleva.
           Lo único que se pierde son las notas. -->
      {@const puedeApagarDeUnClic = Boolean(mia) && misNotas === 0}
      <div class="bloque-lectura">
        {#if varias}<p class="subtitulo dato">{rotuloEdicion(e.idioma)}</p>{/if}

        <!-- POR DENTRO siguen siendo cuatro botones de envío en un mismo form:
             eso es lo que lo hace funcionar sin JavaScript. No convertirlo en
             otra cosa; lo que cambió es solo cómo se reparten en el espacio.
             `.estado-lectura` es una rejilla de UNA fila y no el segmentado que
             se desliza: en esta columna, deslizarse dejaba opciones fuera, y una
             opción que no se ve es una opción que no existe. -->
        <!--
          Es un SELECTOR de estado: apretar un botón corrige la lectura vigente y
          nunca bifurca. Lo garantiza `marcarEstado`, no esta pantalla. Empezar otra
          vuelta es un acto distinto y tiene su propio botón, «Releer», más abajo.

          Esa separación es la que arregló el duplicado, que apareció dos veces en
          producción: mientras cualquier cambio de estado sobre un libro terminado
          insertaba una lectura nueva, corregirse dejaba dos filas «terminado» del
          mismo libro y «Terminado este año» lo contaba dos veces.

          El botón ACTIVO apaga. Con `formaction`, que es HTML de siempre: el mismo
          formulario, otro destino, sin una línea de JavaScript. Cuando hay algo que
          perder —las notas de esa lectura— el apagado no va acá: va en el bloque de
          más abajo, con su aviso. No se destruye trabajo humano de un clic sin
          decirlo.
        -->
        <form method="POST" action="?/marcarLectura" class="estado-lectura" use:enhance={alMarcarEstado}>
          <input type="hidden" name="edicionId" value={e.id} />
          {#each ESTADOS as opcion (opcion.valor)}
            {@const activa = mia?.estado === opcion.valor}
            <button
              type="submit"
              name={activa && puedeApagarDeUnClic ? undefined : 'estado'}
              value={activa && puedeApagarDeUnClic ? '' : opcion.valor}
              formaction={activa && puedeApagarDeUnClic ? '?/quitarLectura' : undefined}
              class:activo={activa}
              aria-pressed={activa}
              title={activa && puedeApagarDeUnClic
                ? `Quitar «${opcion.etiqueta}»`
                : opcion.etiqueta}
            >{opcion.etiqueta}</button>
          {/each}
        </form>

        {#if mia && !puedeApagarDeUnClic}
          <!-- Quitar el estado cuando hay algo que perder: detrás de un desplegable con
               el aviso, que es el patrón del producto para todo lo destructivo. Las
               notas se van con la lectura porque `nota.lectura_id` es `cascade`. -->
          <details>
            <summary>{m.obra_quitar_mi_estado()}</summary>
            <p class="subtitulo">
              {m.obra_quitar_estado_ayuda({ cantidad: misNotas })}
            </p>
            <form method="POST" action="?/quitarLectura" use:enhance>
              <input type="hidden" name="edicionId" value={e.id} />
              <button type="submit" class="peligro">{m.obra_quitar_mi_estado()}</button>
            </form>
          </details>
        {/if}

        {#if form && 'estadoQuitado' in form && form.estadoQuitado}
          <Aviso clave={form}>{m.obra_estado_quitado()}</Aviso>
        {/if}

        {#if form && 'relecturaEmpezada' in form && form.relecturaEmpezada}
          <Aviso clave={form}>{m.obra_relectura_empezada()}</Aviso>
        {/if}

        {#if data.lecturas[e.id]?.estado === 'leyendo'}
          <Progreso pct={data.lecturas[e.id]?.progresoPct ?? 0} paginas={e.paginas} />
          <form method="POST" action="?/progreso" class="en-linea" use:enhance>
            <input type="hidden" name="edicionId" value={e.id} />
            <!--
              Se pide la PÁGINA cuando la edición sabe cuántas tiene, que es como lo
              cuenta cualquiera con el libro en la mano, y el porcentaje cuando no.
              Antes era siempre el porcentaje, y el rótulo lo decía —honesto, porque
              `edicion.paginas` está vacío en casi todas las ediciones: Calibre no lo
              trae—. Lo que se guarda sigue siendo el porcentaje en las dos ramas.
            -->
            {#if e.paginas}
              <input type="hidden" name="totalPaginas" value={e.paginas} />
              <label for="pagina-{e.id}">{m.obra_voy_en_la_pagina()}</label>
              <input
                id="pagina-{e.id}"
                name="pagina"
                class="dato"
                type="number"
                min="0"
                max={e.paginas}
                value={Math.round(((data.lecturas[e.id]?.progresoPct ?? 0) / 100) * e.paginas)}
              />
              <span class="subtitulo dato">de {e.paginas}</span>
            {:else}
              <label for="pct-{e.id}">{m.obra_progreso_pct()}</label>
              <input
                id="pct-{e.id}"
                name="pct"
                class="dato"
                type="number"
                min="0"
                max="100"
                value={data.lecturas[e.id]?.progresoPct ?? 0}
              />
            {/if}
            <button type="submit" class="secundario">{m.accion_guardar()}</button>
          </form>
          {#if !e.paginas}
            <p class="subtitulo">
              {m.obra_progreso_ayuda()}
            </p>
          {/if}
        {/if}

        {#if data.lecturas[e.id] && ['terminado', 'abandonado'].includes(data.lecturas[e.id]!.estado)}
          <!-- Acá había un desplegable «Valoración» que escribía
               `lectura.valoracion`, por lectura y por EDICIÓN. Se fue a la
               sección «Reseñas» de más abajo, que es de la OBRA: con tres
               ediciones había tres puntajes del mismo libro y la ficha, que
               enlaza a /obra/N, no tenía forma de elegir cuál mostrar. -->
          <!--
            La fecha en que se terminó, editable. `marcarEstado` escribe la de hoy, que
            es el defecto correcto y falso muy a menudo: se cargan libros leídos hace
            años, y con la fecha de hoy todos caen en «Terminado este año».

            `type="date"` y no un calendario propio: el del sistema operativo ya sabe de
            husos, de idiomas y de teclado, y en un teléfono abre la rueda nativa. `max`
            es hoy — una fecha futura no es un dato, es un error de tecleo.
          -->
          {#if mia?.fin}
            <form method="POST" action="?/fechaFin" class="en-linea" use:enhance>
              <input type="hidden" name="edicionId" value={e.id} />
              <label for="fin-{e.id}">
                {mia.estado === 'terminado' ? m.obra_lo_termine_el() : m.obra_lo_deje_el()}
              </label>
              <input
                id="fin-{e.id}"
                name="fin"
                class="dato"
                type="date"
                value={new Date(mia.fin).toISOString().slice(0, 10)}
                max={new Date().toISOString().slice(0, 10)}
              />
              <button type="submit" class="secundario">{m.accion_guardar()}</button>
            </form>
          {/if}

          <!--
            Releer: la única puerta de esta pantalla que empieza una lectura nueva de
            la misma edición, y por eso es un botón aparte y explícito. Los tres de
            arriba corrigen; este bifurca. Cuando las dos cosas entraban por el mismo
            lugar, equivocarse y releer eran indistinguibles, y de ahí salían los
            libros duplicados en «Terminado este año».
          -->
          <form method="POST" action="?/releer" class="en-linea" use:enhance>
            <input type="hidden" name="edicionId" value={e.id} />
            <button type="submit" class="secundario">{m.obra_releer()}</button>
            <span class="subtitulo">{m.obra_releer_ayuda()}</span>
          </form>
        {/if}
      </div>
    {/each}

    <!--
      Quién lo leyó, y cuántas vueltas le dio cada uno.

      Va DEBAJO de «Tu lectura» y en su propia sección porque «Tu lectura» es tu
      relación con el libro —los botones, el progreso, releer— y esto es la de la
      casa. Mezclarlas dejaba un rótulo que dice «tu» encima de lecturas ajenas.

      Una línea por VUELTA y no por persona: releer es una lectura nueva, y hasta
      ahora eso no se veía en ninguna pantalla. Las estrellas son la reseña de esa
      persona sobre la OBRA, así que quien tiene dos vueltas muestra el mismo
      puntaje en las dos — es una sola reseña, la del libro y no la de la vuelta.
    -->
    <Rotulo contador={data.vueltas.length}>{m.obra_quien_lo_leyo()}</Rotulo>
    {#if form && 'vueltaBorrada' in form && form.vueltaBorrada}
      <Aviso clave={form}>
        {form.vueltaBorrada.notas > 0
          ? m.obra_vuelta_borrada({ cantidad: form.vueltaBorrada.notas })
          : m.obra_vuelta_borrada_sola()}
      </Aviso>
    {/if}

    {#if data.vueltas.length === 0}
      <p class="vacio">{m.obra_nadie_lo_leyo()}</p>
    {:else}
      <ul class="lista-simple vueltas">
        {#each data.vueltas as v (v.lecturaId)}
          {@const mia = v.usuarioId === data.usuario?.id}
          <li class="vuelta">
            <Avatar nombre={v.nombre} usuarioId={v.usuarioId} avatar={v.avatar} tamano="fila" />
            <div class="cuerpo-vuelta">
              <p class="firma-vuelta">
                <strong>{v.nombre}</strong>
                <!-- Sin reseña no van estrellas apagadas: no va nada, igual que
                     `Avatar` no dibuja una silueta genérica sin foto. -->
                {#if v.puntaje !== null}
                  <Estrellas valor={v.puntaje} etiqueta="{v.puntaje} de 5" />
                {/if}
              </p>
              <p class="dato">
                {vueltaEnPalabras(v)}
                <!-- La edición solo cuando la obra tiene más de una: si no, es
                     repetir el título del libro que ya está arriba. -->
                {#if varias}· {rotuloEdicion(v.idioma).toLowerCase()}{/if}
              </p>
            </div>

            <!--
              Borrar una vuelta PROPIA. Las ajenas no llevan cruz: la lista es de
              toda la casa y lo que hizo otro no se toca desde acá. El servidor no
              se apoya en esto —`borrarVuelta` filtra por usuario— porque los ids
              de las lecturas ajenas están en esta misma página.

              Sin notas, un clic y se va: no hay nada que avisar, igual que
              «Quitar mi estado» se apaga de un clic cuando no hay nada que
              perder. Con notas, la cruz se convierte EN EL SITIO en un botón que
              dice cuántas se lleva — `nota.lectura_id` es `cascade` y no se
              destruye trabajo humano en silencio.
            -->
            {#if mia}
              <form method="POST" action="?/borrarVuelta" class="borrar-vuelta" use:enhance>
                <input type="hidden" name="lecturaId" value={v.lecturaId} />
                {#if v.notas > 0 && confirmando === v.lecturaId}
                  <button type="submit" class="peligro chico">
                    {m.obra_borrar_con_notas({ cantidad: v.notas })}
                  </button>
                {:else if v.notas > 0}
                  <button
                    type="button"
                    class="quitar"
                    aria-label={m.obra_borrar_vuelta_y_notas({ cantidad: v.notas })}
                    onclick={() => (confirmando = v.lecturaId)}
                  >×</button>
                {:else}
                  <button type="submit" class="quitar" aria-label={m.obra_borrar_vuelta()}>×</button>
                {/if}
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <!-- Se podía agregar un libro a una lista y después, desde el libro, no
         había forma de saberlo. -->
    <Rotulo contador={data.enListas.length}>{m.obra_en_listas()}</Rotulo>
    {#if data.enListas.length === 0}
      <p class="vacio">{m.obra_sin_listas_esta()}</p>
    {:else}
      <div class="etiquetas">
        {#each data.enListas as l (l.id)}
          <!-- El sello es el nombre y, pegada, la cruz de quitar. Van en un
               contenedor y no anidados porque un <button> dentro de un <a> es
               HTML inválido: el nombre navega a la lista, la cruz la saca. -->
          <span class="sello sello-lista">
            <a href="/listas/{l.id}">{l.nombre}</a>
            <form method="POST" action="?/quitarLista" use:enhance>
              <input type="hidden" name="listaId" value={l.id} />
              <button type="submit" class="quitar" aria-label="Quitar de «{l.nombre}»">×</button>
            </form>
          </span>
        {/each}
      </div>
    {/if}

    {#if data.listas.length === 0}
      <!-- Estar en una lista no impide estar en otras: cuando ya están todas,
           hay que DECIRLO y ofrecer la salida. Antes acá no se renderizaba
           nada y la opción de agregar simplemente desaparecía. -->
      {#if data.enListas.length === 0}
        <p class="vacio">{m.obra_sin_listas_propias()} <a href="/listas">{m.obra_crea_la_primera()}</a>.</p>
      {:else}
        <p class="vacio">
          {m.obra_ya_en_todas_listas()} <a href="/listas">{m.obra_crea_otra()}</a> {m.obra_si_queres_sumarlo()}
        </p>
      {/if}
    {:else}
      <!-- El desplegable ofrece solo las que faltan: agregar dos veces la
           misma obra no hace nada, y ofrecerlo confunde. -->
      <form method="POST" action="?/agregarLista" class="en-linea" use:enhance>
        <select name="listaId" aria-label={m.obra_elegir_lista()}>
          {#each data.listas as l (l.id)}
            <option value={l.id}>{l.nombre}</option>
          {/each}
        </select>
        <button type="submit" class="secundario">{m.obra_agregar()}</button>
      </form>
    {/if}

    <!--
      Recomendárselo a alguien. Va en «Tu lectura» y no en la columna de la obra
      porque es una decisión que se toma sobre el libro, como marcar el estado o
      sumarlo a una lista — no es un dato del libro.

      Colapsado, como prestar y como el alta de notas: la ficha no puede volver a
      ser el muro de formularios que era (deuda 6 de §12).

      RECOMENDAR NO ES COMPARTIR. Compartir es mandarle el enlace de esta pantalla,
      que cualquier cuenta con sesión abre; no hace falta ninguna función para eso.
      Recomendar deja escrito el motivo y aparece en el inicio de la otra persona.
    -->
    <!-- Con una sola cuenta en la casa no hay nada que recomendar, así que el
         bloque no se emite: un rótulo que solo dice «no hay a quién» es ruido, y
         el CTA de dar de alta una cuenta pertenece a Admin, no a la ficha de un
         libro. Quien administra ya sabe dónde se crean. -->
    {#if data.destinatarios.length > 0}
      <Rotulo>{m.obra_recomendar()}</Rotulo>
      <!-- La confirmación dice A QUIÉN, y no solo «listo»: el desplegable puede
           tener veinte nombres y equivocarse de persona es el error probable. -->
      {#if form && 'recomendado' in form && form.recomendado}
        <Aviso clave={form}>Se lo recomendaste a {form.recomendado}.</Aviso>
      {/if}

      <details>
        <summary>{m.obra_recomendar_a_alguien()}</summary>
        <p class="subtitulo">
          {m.obra_recomendar_ayuda()}
        </p>
        <form method="POST" action="?/recomendar" use:enhance>
          <div class="campo">
            <!-- «¿A quién se lo recomendás?» y no «¿A quién?»: el formulario de
                 prestar, en esta misma pantalla, ya tiene un «¿A quién?». Dos
                 controles distintos con el mismo nombre accesible se anuncian
                 igual, y quien navega con teclado o lector de pantalla no puede
                 saber cuál es cuál. -->
            <label for="recomendar-a">{m.obra_a_quien_recomendas()}</label>
            <!-- Agrupado por localización: «Ana» de una casa y «Ana» de otra son
                 dos personas. A diferencia de prestar, acá se ofrecen TODAS las
                 cuentas — un libro físico se da en la mano, una recomendación
                 viaja. -->
            <select id="recomendar-a" name="aUsuarioId" required>
              {#each porLocalizacion(data.destinatarios) as grupo (grupo.id)}
                <optgroup label={grupo.nombre}>
                  {#each grupo.dentro as persona (persona.id)}
                    <option value={persona.id}>{persona.nombre}</option>
                  {/each}
                </optgroup>
              {/each}
            </select>
          </div>
          <div class="campo">
            <label for="recomendar-mensaje">{m.obra_por_que()}</label>
            <!-- Obligatorio: sin motivo, esto no da nada que el enlace no diera
                 gratis. Es lo que la ficha del inicio dibuja entre comillas. -->
            <input
              id="recomendar-mensaje"
              name="mensaje"
              type="text"
              maxlength="500"
              placeholder={m.obra_recomendar_ejemplo()}
              required
            />
          </div>
          <button type="submit" class="secundario">{m.obra_recomendar()}</button>
        </form>
      </details>
    {/if}
  </aside>
</div>

<style>
  /* El aviso de una ficha mínima: un bloque con filete, no una alarma. No es un
     error del producto —el proveedor no tenía el libro— y el tono lo dice. */
  .ficha-minima {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--espacio-6);
    padding: var(--espacio-6) 0;
    border-bottom: var(--borde);
  }

  .ficha-minima .subtitulo {
    flex: 1 1 18rem;
    min-width: 0;
    margin: 0;
  }

  .recepcion {
    margin-top: 1.25rem;
  }

  /* Prosa como la sinopsis —el tratamiento tipográfico lo comparten en app.css—
     pero con clase propia: `.sinopsis` significa la sinopsis de ESTA edición, y
     una descripción de un tercero no lo es aunque se lea igual. Compartir la
     clase hacía que `.sinopsis` casara dos elementos. Este aire la separa de
     las cifras de arriba. */
  .descripcion-goodreads {
    margin: var(--espacio-6) 0 0;
  }

  .valoracion strong {
    font-size: 1.25rem;
  }

  /* Los géneros de Goodreads NO son enlaces: no hay faceta de género todavía,
     y un <a> que no lleva a ninguna parte es peor que un texto. Cuando exista
     la curaduría de géneros, acá van enlaces. */
  .recepcion .sello {
    cursor: default;
  }

  /* La tapa y los datos de la obra, uno al lado del otro, dentro del panel de
     radio 12px: la pantalla abre con el LIBRO y no con una lista de campos.
     Envuelve: a 320px los 120px de portada dejarían unos 170px de texto. */
  .contratapa {
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-8);
    align-items: flex-start;
    margin-bottom: var(--espacio-6);
  }

  .datos-obra {
    flex: 1 1 14rem;
    min-width: 0;
  }

  /* El título de una OBRA es contenido, no el nombre de la pantalla: se queda en
     los 26px del h1 del sistema y no sube a los 34 de `.cabecera-pantalla`. Por
     eso esta ficha no lleva esa clase. */
  .datos-obra h1 {
    font-size: var(--texto-h1);
    margin-bottom: 0.25rem;
  }

  /* El icono + palabra lo compone `.con-icono` y el contador `.anotacion`, los
     dos en app.css: son contratos del sistema y estaban copiados acá. */
  .anotaciones {
    margin: var(--espacio-3) 0 0;
  }

  /* Los tres controles de «Tu lectura» —progreso, valoración y fecha— son la
     misma forma: un rótulo, UNA caja y un botón. Antes cada uno medía distinto
     —el número angosto, el desplegable al ancho de «Sin valorar», la fecha al
     ancho que le da el navegador— y los botones eran de 44px en una columna de
     16rem. Acá se igualan: el rótulo arriba, la caja ocupando el hueco y el
     botón a su lado, del tamaño de un renglón de operación. */
  .tu-lectura form.en-linea {
    align-items: center;
    gap: var(--espacio-4);
  }

  .tu-lectura form.en-linea label {
    flex: 1 1 100%;
  }

  .tu-lectura form.en-linea input,
  .tu-lectura form.en-linea select {
    flex: 1 1 6rem;
    min-width: 0;
    width: auto;
  }

  /* El botón mide lo MISMO que la caja de al lado: 44px los dos. Con `chico`
     quedaba ocho píxeles más bajo que su propio campo, que es la clase de
     desprolijidad que se ve sin poder nombrarla. Acá no aplica la excepción de
     36px del renglón de operación: esto no es un renglón, es un par
     campo-botón, y el objetivo de toque es el botón mismo. */
  .tu-lectura form.en-linea button {
    flex: none;
    min-height: var(--toque-min);
  }

  .bloque-lectura {
    margin-bottom: 1.25rem;
  }

  /* Un ejemplar es un renglón de inventario, y ahora lo es de verdad: `.ops` le
     pone el filete y el relleno, así que acá solo queda lo del contenido.
     Los dos sellos van juntos y con su hueco: `.sello` trae un margen pensado
     para una fila DE sellos y acá conviven con una línea de texto debajo. */
  .sellos-ejemplar {
    display: block;
  }

  .op > .cuerpo .subtitulo {
    display: block;
  }

  .op > .acciones {
    max-width: 100%;
  }

  .envio-email {
    min-width: 0;
  }

  .envio-email input[type='email'] {
    flex: 1 1 16rem;
    min-width: 0;
    width: 100%;
  }

  .envio-email select {
    min-width: 0;
    max-width: 100%;
  }

  .envio-email button {
    flex: none;
  }

  /* La acción de un rótulo que NO es navegación: abre la ficha bibliográfica en
     el sitio. Se ve como el «Ver todos →» de al lado —es el mismo lugar y el
     mismo peso— pero es un botón, porque no lleva a ninguna parte. */
  .enlace-accion {
    min-height: auto;
    padding: 0;
    border: none;
    background: none;
    color: var(--texto-enlace);
    font-size: var(--texto-menor);
    font-weight: var(--peso-normal);
    text-decoration: none;
    cursor: pointer;
  }

  .enlace-accion:hover {
    background: none;
    color: var(--acento-activo);
  }

  .edicion + .edicion {
    margin-top: 1.75rem;
  }

  /* La nota es una cita: papel hundido y el texto en la serif de lectura. */
  .nota {
    background: var(--superficie-hundida);
  }

  .texto-nota {
    margin: 0 0 0.25rem;
    font-family: var(--fuente-titulo);
    font-size: 0.9375rem;
  }

  /* ── Quién lo leyó ───────────────────────────────────────────────────── */

  /* Más juntas que las reseñas: acá cada renglón son dos líneas de dato, no un
     párrafo de prosa, y viven en la columna estrecha. */
  .vueltas {
    margin-bottom: 1.5rem;
  }

  .vuelta {
    display: flex;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .cuerpo-vuelta {
    flex: 1;
    min-width: 0;
  }

  .firma-vuelta {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
    margin: 0;
  }

  /* La cruz al margen derecho, alineada con el nombre y no con el renglón de la
     fecha: es una acción sobre la vuelta entera, y arriba es donde se la busca. */
  .borrar-vuelta {
    flex: none;
    margin-top: 0.125rem;
  }

  /* Confirmando, el botón baja a su propio renglón. Al costado —donde vive la
     cruz— una etiqueta de cinco palabras en una columna de 21rem comprimía la
     fecha a tres líneas, y lo que hay que leer antes de apretar es justamente
     cuántas notas se lleva. */
  .borrar-vuelta:has(.peligro) {
    flex-basis: 100%;
    margin: 0.25rem 0 0 2rem;
  }

  /* Esta cruz NO es la diminuta del sello: es la única acción de su renglón y se
     aprieta con el pulgar. Va al alto del token de control compacto, que el
     sistema fija en 24px por WCAG 2.5.8 (AA) y una prueba E2E vigila. */
  .borrar-vuelta .quitar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--alto-sello);
    min-height: var(--alto-sello);
    font-size: 1rem;
  }

  /* ── Reseñas ─────────────────────────────────────────────────────────── */

  /* `scroll-margin-top` porque a esta sección se llega por ancla desde las
     estrellas de cualquier ficha del sistema: sin él, la barra pegajosa de
     arriba tapa el rótulo justo cuando el salto termina. */
  .resenas {
    margin-top: 2rem;
    scroll-margin-top: 5rem;
  }

  .resenas .valoracion {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  /* El control propio, separado del promedio por más aire del que hay entre
     renglones: son dos cosas distintas —lo que opina la casa y lo que opinás
     vos— y pegadas se leen como una sola fila de diez estrellas. */
  .mi-puntaje {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex-wrap: wrap;
    margin: 0.875rem 0;
    padding: 0.625rem 0.75rem;
    border: var(--borde);
    border-radius: var(--radio);
    background: var(--superficie-hundida);
  }

  .resena {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
  }

  .cuerpo-resena {
    flex: 1;
    min-width: 0;
  }

  .firma {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin: 0 0 0.25rem;
  }

  /* Prosa: la serif de lectura, igual que una nota. Es lo que alguien escribió
     sobre un libro, no un metadato del catálogo. */
  .texto-resena {
    margin: 0;
    font-family: var(--fuente-titulo);
    font-size: 0.9375rem;
    line-height: 1.55;
  }

  /* El diálogo. `::backdrop` apaga la página sin taparla del todo: detrás sigue
     estando el libro del que se está hablando, y verlo ayuda a escribir. */
  .dialogo-resena {
    width: min(30rem, calc(100vw - 2rem));
    padding: 1.25rem;
    border: var(--borde);
    border-radius: var(--radio);
    background: var(--superficie-ficha);
    color: var(--tinta);
  }

  .dialogo-resena::backdrop {
    background: rgb(0 0 0 / 0.45);
  }

  .dialogo-resena h2 {
    margin: 0;
  }

  .dialogo-resena .subtitulo {
    margin: 0 0 0.75rem;
  }

  .dialogo-resena label {
    display: block;
    margin-top: 0.75rem;
  }

  .dialogo-resena textarea {
    width: 100%;
    resize: vertical;
  }

  /* Cancelar a la izquierda, guardar a la derecha, y el borrado en el medio con
     el aire de un separador: el destructivo no se pone al lado del confirmatorio,
     que es donde el dedo va sin mirar. */
  .botones-resena {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .botones-resena > :last-child {
    margin-left: auto;
  }

  /* Un botón que lleva SOLO el icono. Cuadrado, para que no se lea como un
     botón de texto al que se le olvidó la palabra. La palabra está: vive en el
     `aria-label`, que es de donde la toma quien no ve el dibujo. */
  .icono {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--alto-control);
    padding: 0;
  }
</style>
