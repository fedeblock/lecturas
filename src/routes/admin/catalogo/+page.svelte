<script lang="ts">
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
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

<svelte:head><title>{m.admin_el_catalogo()} · {m.admin_titulo()} · BlockReads</title></svelte:head>

<p class="conteo"><a href="/admin">{m.admin_volver()}</a></p>
<h1>{m.admin_sincronizar()}</h1>

{#if form?.error}<p class="error">{form.error}</p>{/if}

<Rotulo>{m.cat_sincronizar_calibre()}</Rotulo>
<p class="subtitulo">
  {m.cat_lee_antes()} <code>metadata.db</code> {m.cat_lee_despues()}
</p>
<!--
  Los números vienen de medir, y distinguen el PRIMER sync de los siguientes. Antes
  esta pantalla decía «alrededor de 45 segundos» a secas: era el primer sync en un
  portátil, y no describía ni el primero en el servidor ni el uso normal en ninguna parte.
-->
<p class="subtitulo">
  <strong>{m.cat_primer_sync_fuerte()}</strong> {m.cat_primer_sync_despues()}
</p>
<p class="subtitulo">
  {m.cat_siguientes_antes()} <strong>{m.cat_siguientes_fuerte()}</strong>{m.cat_siguientes_despues()}
</p>

{#if !data.calibreConfigurado}
  <p class="error">
    {m.admin_falta_calibre_antes()} <code>CALIBRE_LIBRARY_PATH</code> {m.cat_falta_calibre()}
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
    {sincronizando ? m.cat_sincronizando() : m.cat_sincronizar_ahora()}
  </button>
</form>

{#if form && 'resumen' in form && form.resumen}
  <Aviso clave={form}>{m.cat_sync_completa()}</Aviso>
  <ul class="lista-simple">
    <li>{m.cat_leidos({ n: form.resumen.leidos })}</li>
    <li>{m.cat_nuevos({ n: form.resumen.nuevos })}</li>
    <li>{m.cat_actualizados({ n: form.resumen.actualizados })}</li>
    <li>{m.cat_existentes({ n: form.resumen.existentes })}</li>
    <li>{m.cat_en_revision({ n: form.resumen.enRevision })}</li>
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
        {m.cat_conflictos({ n: form.resumen.conflictos })}
      </li>
    {/if}
    {#if form.resumen.fallidos > 0}
      <li class="alarma">
        {m.cat_fallidos({ n: form.resumen.fallidos })}
      </li>
    {/if}
    {#if form.resumen.borrados > 0}
      <li>{m.cat_borrados({ n: form.resumen.borrados })}</li>
    {/if}
    {#if form.resumen.retirados > 0}
      <li>{m.cat_retirados({ n: form.resumen.retirados })}</li>
    {/if}
    <!--
      Los tags cuentan vínculos y no libros, así que no entran en la suma de
      arriba. Se muestran igual que las bajas y por el mismo motivo: una edición
      puede perder tags aunque su libro se omitiera por huella, y sin este
      renglón el borrado no aparecería en ningún lado.
    -->
    {#if form.resumen.tagsAgregados > 0}
      <li>{m.cat_tags_agregados({ n: form.resumen.tagsAgregados })}</li>
    {/if}
    {#if form.resumen.tagsBorrados > 0}
      <li>{m.cat_tags_borrados({ n: form.resumen.tagsBorrados })}</li>
    {/if}
    {#if form.resumen.bajasOmitidas > 0}
      <li class="alarma">
        {m.cat_bajas_omitidas({ n: form.resumen.bajasOmitidas })}
      </li>
    {/if}
    <li class="subtitulo">
      {m.cat_omitidos({ n: form.resumen.omitidos })}
    </li>
  </ul>
{/if}

<Rotulo contador={data.pendientesSemantica}>{m.cat_indice_semantico()}</Rotulo>
<ul class="ops">
  <li class="op">
    <span class="rotulo-op">{m.cat_pendientes()}</span>
    <span class="cuerpo">
      {m.cat_ediciones_esperan({ cantidad: data.pendientesSemantica })}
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
        aria-label={m.cat_cuantas_indexar()}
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
        {indexandoSemantica ? m.cat_actualizando() : m.cat_actualizar_tanda()}
      </button>
    </form>
    <p class="ayuda">
      {m.cat_tanda_ayuda({ max: TANDA_MAXIMA })}
    </p>
  </li>
</ul>

{#if form && 'indexacionSemantica' in form && form.indexacionSemantica}
  {@const r = form.indexacionSemantica}
  {#if r.reintentados > 0}
    <p class="error">
      {m.cat_trabajos_quedaron({ cantidad: r.reintentados })}
      {m.cat_hay_disponibles({ n: r.quedan })}
    </p>
  {:else}
    <Aviso clave={form}>
      {m.cat_trabajos_completados({ cantidad: r.completados })}
      {m.cat_quedan_disponibles({ n: r.quedan })}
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
<Rotulo contador={data.sinDatos}>{m.cat_datos_que_faltan()}</Rotulo>
{#if data.sinDatos === 0}
  <p class="vacio">
    {m.cat_sin_datos_vacio()}
  </p>
{:else}
  <p class="subtitulo">
    {m.cat_libros_sin_datos({ cantidad: data.sinDatos })}{m.cat_sin_datos_despues()}
  </p>
  <p class="subtitulo">
    {m.cat_de_diez_antes()} <strong>{m.cat_de_diez_fuerte()}</strong> {m.cat_de_diez_despues()}
  </p>
  <form method="POST" action="?/enriquecer" use:enhance>
    <button type="submit">{m.cat_buscar_los_datos()}</button>
  </form>
{/if}

{#if form && 'enriquecimiento' in form && form.enriquecimiento}
  {@const r = form.enriquecimiento}
  <Aviso clave={form}>
    {m.cat_fichas_completadas({ cantidad: r.completados })}
    {#if r.reintentados > 0}
      {m.cat_sin_datos_ahora({ n: r.reintentados })}
    {/if}
    {#if r.errores > 0}{m.cat_descartados({ n: r.errores })}{/if}
    {#if r.quedan > 0}{m.cat_quedan_en_cola({ n: r.quedan })}{/if}
  </Aviso>
{/if}

<Rotulo contador={data.propuestas.length}>{m.cat_propuestas()}</Rotulo>
<p class="subtitulo">
  {m.cat_propuestas_ayuda()}
</p>

{#if form && 'propuestaAplicada' in form && form.propuestaAplicada}
  <Aviso clave={form}>{m.cat_propuesta_aplicada({ n: form.propuestaAplicada })}</Aviso>
{/if}
{#if form && 'propuestaRechazada' in form && form.propuestaRechazada}
  <Aviso clave={form}>{m.cat_propuesta_rechazada({ n: form.propuestaRechazada })}</Aviso>
{/if}

{#if data.propuestas.length === 0}
  <p class="vacio">{m.cat_sin_propuestas()}</p>
{:else}
  <ul class="lista-simple">
    {#each data.propuestas as item (item.propuesta.id)}
      <li class="tarjeta">
        <strong>{item.titulo}</strong>
        <span class="subtitulo">{m.cat_fuente({ proveedor: item.propuesta.proveedor })}</span>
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
                  <strong>{campo}</strong>: {mostrarValor(valor)} <span>{m.cat_solo_informativo()}</span>
                </p>
              {/if}
            {/if}
          {/each}
          <div class="acciones-propuesta">
            <button type="submit" class="secundario">{m.cat_aplicar_campos()}</button>
            <button type="submit" class="secundario" formaction="?/rechazarPropuesta">{m.cat_rechazar()}</button>
          </div>
        </form>
      </li>
    {/each}
  </ul>
{/if}

<Rotulo>{m.cat_revertir()}</Rotulo>
<p class="subtitulo">
  {m.cat_revertir_ayuda()}
</p>

{#if form && 'revertido' in form && form.revertido}
  <Aviso clave={form}>
    {m.cat_ejemplares_borrados({
      cantidad: form.revertido.ejemplaresBorrados,
      lote: form.revertido.loteId
    })}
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
  <p class="vacio">{m.cat_sin_lotes()}</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>{m.cat_lote()}</th><th>{m.cat_fichero()}</th><th>{m.cat_filas()}</th><th>{m.cat_fecha()}</th><th></th></tr>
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
                  {m.cat_revertir_lote({ n: l.id })}
                </button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<Rotulo contador={data.huerfanas.length}>{m.cat_huerfanas()}</Rotulo>
<p class="subtitulo">
  {m.cat_huerfanas_ayuda()}
</p>

{#if data.huerfanas.length === 0}
  <p class="vacio">{m.cat_sin_huerfanas()}</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>{m.obra_campo_titulo()}</th><th>{m.obra_campo_idioma()}</th><th>{m.cat_origen()}</th></tr>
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

