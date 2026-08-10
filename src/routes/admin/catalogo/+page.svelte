<script lang="ts">
  import { enhance } from '$app/forms';
  import { fechaYHora } from '$lib/formatos';
  import { TANDA_MINIMA, TANDA_MAXIMA, TANDA_POR_DEFECTO } from '$lib/tanda-indexacion';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  // El sync tarda del orden de 45 segundos y no informa progreso a propósito.
  // Sin este estado el botón se queda igual que antes de pulsarlo y la pantalla
  // parece colgada.
  let sincronizando = $state(false);
  let indexandoSemantica = $state(false);

  const conHora = (d: Date | string | number) =>
    fechaYHora(d, { dateStyle: 'short', timeStyle: 'short' });
  const camposAplicables = new Set(['titulo', 'idioma', 'editorial', 'anio', 'paginas', 'sinopsis', 'tags']);
  const mostrarValor = (valor: unknown) => Array.isArray(valor) ? valor.join(', ') : String(valor);
</script>

<svelte:head><title>Catálogo · Administración · BlockReads</title></svelte:head>

<p class="conteo"><a href="/admin">← Administración</a></p>
<h1>Sincronizar y mantener</h1>

{#if form?.error}<p class="error">{form.error}</p>{/if}

<Rotulo>Sincronizar Calibre</Rotulo>
<p class="subtitulo">
  Lee <code>metadata.db</code> en solo lectura y da de alta como ejemplar digital cada libro que
  todavía no esté en el catálogo. Es idempotente: volver a lanzarla no duplica nada.
</p>
<!--
  Los números vienen de medir, y distinguen el PRIMER sync de los siguientes. Antes
  esta pantalla decía «alrededor de 45 segundos» a secas: era el primer sync en un
  portátil, y no describía ni el primero en el servidor ni el uso normal en ninguna parte.
-->
<p class="subtitulo">
  <strong>El primer sync tarda unos cuatro minutos y medio</strong> en el servidor con los ~2000
  libros de esta biblioteca: da de alta todo el catálogo de una vez. No muestra progreso
  mientras tanto — la página espera, no está colgada, no la recargues.
</p>
<p class="subtitulo">
  Los siguientes tardan <strong>segundos</strong>: los libros que no cambiaron en Calibre se
  saltan por huella, sin consultarlos. Medido, 6 s para 2064 libros con 1854 saltados.
</p>

{#if !data.calibreConfigurado}
  <p class="error">
    Falta <code>CALIBRE_LIBRARY_PATH</code> en el entorno: el botón va a fallar hasta que esté.
  </p>
{/if}

<form
  method="POST"
  action="?/sincronizar"
  use:enhance={() => {
    sincronizando = true;
    return async ({ update }) => {
      await update();
      sincronizando = false;
    };
  }}
>
  <button type="submit" disabled={sincronizando}>
    {sincronizando ? 'Sincronizando… (puede tardar un minuto)' : 'Sincronizar ahora'}
  </button>
</form>

{#if form && 'resumen' in form && form.resumen}
  <Aviso clave={form}>Sincronización completa.</Aviso>
  <ul class="lista-simple">
    <li>Libros leídos de Calibre: {form.resumen.leidos}</li>
    <li>Nuevos en el catálogo: {form.resumen.nuevos}</li>
    <li>Actualizados desde Calibre: {form.resumen.actualizados}</li>
    <li>Ya estaban: {form.resumen.existentes}</li>
    <li>A la cola de revisión: {form.resumen.enRevision}</li>
    <!--
      Las bajas se muestran SIEMPRE que las haya, y no escondidas en el renglón
      tenue de abajo: borrar un ebook porque desapareció de Calibre es lo único
      destructivo que hace el sync, y una corrida que se lleva veinte libros por
      delante tiene que decirlo donde se lea.
    -->
    <!--
      Un conflicto o un fallo NO son ruido: significan que algo de Calibre no
      entró. Se muestran en rojo y con qué hacer, porque los dos piden una
      persona — fundir dos ediciones o mirar un libro roto.
    -->
    {#if form.resumen.conflictos > 0}
      <li class="alarma">
        {form.resumen.conflictos} ISBN no se escribieron: ya los tiene otra edición.
        Son ediciones duplicadas que hay que fundir a mano.
      </li>
    {/if}
    {#if form.resumen.fallidos > 0}
      <li class="alarma">
        {form.resumen.fallidos} libros fallaron y se saltaron. El resto sí entró;
        el motivo de cada uno está en el registro del servidor.
      </li>
    {/if}
    {#if form.resumen.borrados > 0}
      <li>Ebooks borrados de Calibre, borrados acá: {form.resumen.borrados}</li>
    {/if}
    {#if form.resumen.retirados > 0}
      <li>Ebooks borrados de Calibre, retirados por tener préstamos: {form.resumen.retirados}</li>
    {/if}
    <!--
      Los tags cuentan vínculos y no libros, así que no entran en la suma de
      arriba. Se muestran igual que las bajas y por el mismo motivo: una edición
      puede perder tags aunque su libro se omitiera por huella, y sin este
      renglón el borrado no aparecería en ningún lado.
    -->
    {#if form.resumen.tagsAgregados > 0}
      <li>Tags nuevos desde Calibre: {form.resumen.tagsAgregados}</li>
    {/if}
    {#if form.resumen.tagsBorrados > 0}
      <li>Tags que quitaste en Calibre, quitados acá: {form.resumen.tagsBorrados}</li>
    {/if}
    {#if form.resumen.bajasOmitidas > 0}
      <li class="alarma">
        Faltaban en Calibre y NO se dieron de baja: {form.resumen.bajasOmitidas}.
        O están prestados ahora mismo, o la biblioteca encogió a menos de la mitad
        y se frenaron todas las bajas por si la ruta apunta a otra biblioteca.
      </li>
    {/if}
    <li class="subtitulo">
      Sin cambios desde la última corrida, no consultados: {form.resumen.omitidos}
    </li>
  </ul>
{/if}

<Rotulo contador={data.pendientesSemantica}>Índice semántico pendiente</Rotulo>
<ul class="ops">
  <li class="op">
    <span class="rotulo-op">Pendientes</span>
    <span class="cuerpo">
      {data.pendientesSemantica}
      {data.pendientesSemantica === 1 ? 'edición espera' : 'ediciones esperan'}
    </span>
    <form
      method="POST"
      action="?/indexarSemantica"
      class="en-linea"
      use:enhance={() => {
        indexandoSemantica = true;
        return async ({ update }) => {
          await update();
          indexandoSemantica = false;
        };
      }}
    >
      <!--
        El número va con `min`/`max` y el servidor lo acota igual: la pantalla
        guía, no protege. Y arranca en lo que queda pendiente si es menos que el
        valor por defecto — pedir diez cuando esperan tres es pedir de más.
      -->
      <!--
        `aria-label` y no un `<label>` con texto escondido: no hay clase para
        esconder texto en `app.css` e inventarla para un campo sería crear un
        patrón nuevo por un caso. Es lo que ya hace el formulario de alta de
        cuentas.
      -->
      <input
        class="cuantas"
        type="number"
        name="cuantas"
        aria-label="Cuántas ediciones indexar"
        min={TANDA_MINIMA}
        max={TANDA_MAXIMA}
        value={Math.min(TANDA_POR_DEFECTO, Math.max(TANDA_MINIMA, data.pendientesSemantica))}
        disabled={indexandoSemantica || data.pendientesSemantica === 0}
      />
      <button
        type="submit"
        class="chico"
        disabled={indexandoSemantica || data.pendientesSemantica === 0}
      >
        {indexandoSemantica ? 'Actualizando…' : 'Actualizar una tanda'}
      </button>
    </form>
    <p class="ayuda">
      Actualiza hasta {TANDA_MAXIMA} ediciones pendientes por tanda. Cada una son hasta
      cuatro llamadas a un tercero y esto corre dentro de la petición, así que una tanda
      grande deja la pantalla esperando: {TANDA_MAXIMA} rondan los cuatro minutos. No
      ejecuta el backfill inicial completo del catálogo.
    </p>
  </li>
</ul>

{#if form && 'indexacionSemantica' in form && form.indexacionSemantica}
  {@const r = form.indexacionSemantica}
  {#if r.reintentados > 0}
    <p class="error">
      No se pudo completar la tanda: {r.reintentados}
      {r.reintentados === 1 ? 'trabajo quedó' : 'trabajos quedaron'} para reintentar.
      Hay {r.quedan} disponibles ahora.
    </p>
  {:else}
    <Aviso clave={form}>
      Tanda semántica procesada: {r.completados}
      {r.completados === 1 ? 'trabajo completado' : 'trabajos completados'}.
      Quedan {r.quedan} disponibles ahora.
    </Aviso>
  {/if}
{/if}

<!--
  Los datos que faltan. Existe porque la cola tenía quien la llenara —escanear un
  ISBN que ningún proveedor conoce— y nadie que la vaciara: el worker estaba escrito
  y no lo corría nada en producción. Ahora hay tres puertas y las tres llaman al
  mismo código: el cron de la noche, este botón, y «Buscar los datos» en la ficha del
  libro concreto.

  El rótulo lleva el contador, así que con la cola vacía —lo normal— dice 0 y no hay
  botón: no se ofrece una acción que no tiene nada que hacer.
-->
<Rotulo contador={data.sinDatos}>Datos que faltan</Rotulo>
{#if data.sinDatos === 0}
  <p class="vacio">
    Ningún libro está esperando datos. Los que se escanean sin ficha aparecen acá
    hasta que un proveedor los conozca.
  </p>
{:else}
  <p class="subtitulo">
    {data.sinDatos === 1
      ? 'Un libro se cargó escaneando su ISBN y todavía no tiene datos'
      : `${data.sinDatos} libros se cargaron escaneando su ISBN y todavía no tienen datos`}:
    su título es el ISBN. Se les vuelve a buscar ficha en las fuentes bibliográficas.
  </p>
  <p class="subtitulo">
    Este botón busca <strong>de diez en diez</strong> — cada uno sale a consultar las
    fuentes de afuera, y trescientas encadenadas dentro de una petición no terminarían
    nunca. El cron de la noche vacía el resto solo.
  </p>
  <form method="POST" action="?/enriquecer" use:enhance>
    <button type="submit">Buscar los datos que faltan</button>
  </form>
{/if}

{#if form && 'enriquecimiento' in form && form.enriquecimiento}
  {@const r = form.enriquecimiento}
  <Aviso clave={form}>
    {r.completados} {r.completados === 1 ? 'ficha completada' : 'fichas completadas'}.
    {#if r.reintentados > 0}
      {r.reintentados} sin datos por ahora, se reintentan más adelante.
    {/if}
    {#if r.errores > 0}{r.errores} descartados: ya tenían datos.{/if}
    {#if r.quedan > 0}Quedan {r.quedan} en la cola.{/if}
  </Aviso>
{/if}

<Rotulo contador={data.propuestas.length}>Propuestas de metadatos</Rotulo>
<p class="subtitulo">
  Datos sugeridos por BNE, Google Books, Wikidata o el proceso de derivación. La ficha
  sólo cambia en los campos que una persona marque y aplique acá.
</p>

{#if form && 'propuestaAplicada' in form && form.propuestaAplicada}
  <Aviso clave={form}>Se aplicaron los campos elegidos de la propuesta #{form.propuestaAplicada}.</Aviso>
{/if}
{#if form && 'propuestaRechazada' in form && form.propuestaRechazada}
  <Aviso clave={form}>Se rechazó la propuesta #{form.propuestaRechazada}.</Aviso>
{/if}

{#if data.propuestas.length === 0}
  <p class="vacio">No hay propuestas pendientes de revisión.</p>
{:else}
  <ul class="lista-simple">
    {#each data.propuestas as item (item.propuesta.id)}
      <li class="tarjeta">
        <strong>{item.titulo}</strong>
        <span class="subtitulo">Fuente: {item.propuesta.proveedor}</span>
        <form method="POST" action="?/aplicarPropuesta" use:enhance>
          <input type="hidden" name="propuestaId" value={item.propuesta.id} />
          {#each Object.entries(item.propuesta.propuesta) as [campo, valor]}
            {#if valor !== undefined}
              {#if camposAplicables.has(campo)}
                <label class="campo-propuesta">
                  <input type="checkbox" name="campo" value={campo} />
                  <span><strong>{campo}</strong>: {mostrarValor(valor)}</span>
                </label>
              {:else}
                <p class="campo-informativo">
                  <strong>{campo}</strong>: {mostrarValor(valor)} <span>(sólo informativo)</span>
                </p>
              {/if}
            {/if}
          {/each}
          <div class="acciones-propuesta">
            <button type="submit" class="secundario">Aplicar campos elegidos</button>
            <button type="submit" class="secundario" formaction="?/rechazarPropuesta">Rechazar propuesta</button>
          </div>
        </form>
      </li>
    {/each}
  </ul>
{/if}

<Rotulo>Revertir una importación</Rotulo>
<p class="subtitulo">
  Borra los ejemplares que creó un lote de CSV. Se niega si alguien ya registró una lectura sobre
  alguno de esos libros, o si alguno llegó a prestarse: en ese caso el dato dejó de ser «lo que
  trajo el CSV». Las obras y ediciones que creó el lote se conservan, y aparecen abajo como
  ediciones sin ejemplares.
</p>

{#if form && 'revertido' in form && form.revertido}
  <Aviso clave={form}>
    Lote #{form.revertido.loteId} revertido: {form.revertido.ejemplaresBorrados}
    ejemplar{form.revertido.ejemplaresBorrados === 1 ? '' : 'es'} borrado{form.revertido.ejemplaresBorrados === 1 ? '' : 's'}.
  </Aviso>
{/if}

<style>
  /* El número, angosto: son tres dígitos como mucho y un campo ancho sugiere
     que se puede pedir cualquier cosa. */
  input.cuantas {
    width: 4.5rem;
    text-align: right;
  }

  .campo-propuesta {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    margin: 0.6rem 0;
  }

  .campo-propuesta input {
    margin-top: 0.25rem;
  }

  .campo-informativo {
    margin: 0.6rem 0;
  }

  .campo-informativo span {
    color: var(--tinta-tenue);
  }

  .acciones-propuesta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
  }
</style>

{#if data.lotes.length === 0}
  <p class="vacio">No hay lotes de importación sin revertir.</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>Lote</th><th>Fichero</th><th>Filas</th><th>Fecha</th><th></th></tr>
      </thead>
      <tbody>
        {#each data.lotes as l (l.id)}
          <tr>
            <td>#{l.id}</td>
            <td>{l.nombreArchivo}</td>
            <td>{l.filas}</td>
            <td>{conHora(l.creado)}</td>
            <td>
              <form method="POST" action="?/revertir" use:enhance>
                <input type="hidden" name="loteId" value={l.id} />
                <button type="submit" class="secundario">
                  Revertir lote #{l.id}
                </button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<Rotulo contador={data.huerfanas.length}>Ediciones sin ejemplares</Rotulo>
<p class="subtitulo">
  Quedan de un lote de importación revertido: la obra y la edición se conservan, pero ninguna
  copia les pertenece. Se muestran para que se sepa que están; esta pantalla no las borra.
</p>

{#if data.huerfanas.length === 0}
  <p class="vacio">No hay ediciones huérfanas.</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>Título</th><th>Idioma</th><th>Origen</th></tr>
      </thead>
      <tbody>
        {#each data.huerfanas as e (e.id)}
          <tr>
            <td>{e.titulo}</td>
            <td>{e.idioma}</td>
            <td>{e.fuenteMetadatos}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

