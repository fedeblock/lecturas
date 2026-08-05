<script lang="ts">
  /**
   * Lo que hizo la casa, un hecho por renglón.
   *
   * **No carga datos: los recibe.** El inicio pide 5 y `/perfil/[id]` pide 30 con
   * cursor, así que cuántos y de quién lo decide la ruta y no el dibujo. Es lo que
   * deja montar el mismo componente en las dos pantallas, que es lo que pedía el
   * roadmap (líneas 535-539).
   */
  import Avatar from './Avatar.svelte';
  import { diasEntre, haceCuanto } from '$lib/tiempo';
  import { fraseDe } from '$lib/actividad-frase';
  import type { Evento } from '$lib/actividad-tipos';

  let {
    eventos,
    /** En un perfil todos los renglones son de la misma persona: su cara sobra. */
    mostrarActor = true
  }: { eventos: Evento[]; mostrarActor?: boolean } = $props();

  /** El destinatario de un préstamo o una recomendación, en sus dos formas. */
  function destinatario(e: Evento) {
    return {
      id: e.extra.aUsuarioId as number | null,
      nombre: e.extra.aNombre as string | null,
      texto: e.extra.aTexto as string | null
    };
  }
</script>

<ul class="muro">
  {#each eventos as e (e.tipo + e.refId)}
    {@const f = fraseDe(e)}
    {@const a = destinatario(e)}
    {@const muestra = (e.extra.muestra ?? []) as { obraId: number; titulo: string }[]}
    {@const cuantos = Number(e.extra.cuantos ?? 0)}
    <li class:sin-cara={!mostrarActor}>
      {#if mostrarActor}
        <Avatar nombre={e.actorNombre} usuarioId={e.actorId} avatar={e.actorAvatar} tamano="fila" />
      {/if}

      <p>
        {#if mostrarActor}<a href="/perfil/{e.actorId}">{e.actorNombre}</a>{/if}
        {f.verbo}{#if f.objeto}
          {#if f.href}<a href={f.href}>{f.objeto}</a>{:else}<strong>{f.objeto}</strong>{/if}
        {/if}{#if e.tipo === 'presto' || e.tipo === 'devolvio' || e.tipo === 'recomendo'}
          <!--
            Las DOS ramas del destinatario. `prestamo_destinatario_ck` solo exige
            una de las dos, así que dibujar solo la de cuenta dejaría los
            préstamos a gente de fuera de casa con el nombre en blanco.

            La preposición la pone `fraseDe` y no esta plantilla: depende del
            verbo. Se presta y se recomienda A alguien, pero se recupera DE
            alguien, y con un «a» fijo el muro decía «recuperó Dune a Tomás».
          -->
          {#if a.id && a.nombre}{f.preposicion} <a href="/perfil/{a.id}">{a.nombre}</a>
          {:else if a.texto}{f.preposicion} {a.texto}{/if}
        {/if}{#if e.tipo === 'lista_item'}
          a <a href="/listas/{e.extra.listaId}">{e.extra.lista}</a>
        {/if}
      </p>

      <time datetime={e.fecha.toISOString()}>{haceCuanto(diasEntre(e.fecha))}</time>

      {#if e.tipo === 'alta' && cuantos > 1}
        <!--
          La ráfaga se abre en el sitio. No hay ruta de lote ni pantalla nueva:
          doce títulos alcanzan para reconocer de qué volcado se trata, y listar
          mil ochocientos sería el problema que la ráfaga vino a resolver.
        -->
        <details>
          <summary>Ver cuáles</summary>
          <ul class="muestra">
            {#each muestra as m (m.obraId)}
              <li><a href="/obra/{m.obraId}">{m.titulo}</a></li>
            {/each}
            {#if cuantos > muestra.length}
              <li class="resto">y {(cuantos - muestra.length).toLocaleString('es-AR')} más</li>
            {/if}
          </ul>
        </details>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .muro {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  /* Tres columnas: la cara, la frase, y cuándo. El `details` de una ráfaga
     cuelga debajo ocupando las tres. */
  .muro > li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: baseline;
    gap: 0.35rem 0.75rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--linea);
  }

  /*
    Sin avatar hay DOS hijos, no tres, y la rejilla tiene que declararlo.

    Con las tres columnas puestas, la frase caía en la primera —`auto`, del
    ancho de su contenido— y la fecha en la segunda —`1fr`, que se estira—: la
    fecha quedaba flotando a media pantalla en vez de pegada a la derecha, y la
    tercera columna vacía. Solo se ve en `/perfil/[id]`, que es la única
    pantalla que pasa `mostrarActor={false}`.
  */
  .muro > li.sin-cara {
    grid-template-columns: 1fr auto;
  }

  .muro > li:last-child {
    border-bottom: none;
  }

  p {
    margin: 0;
  }

  time {
    flex: none;
    font-family: var(--fuente-catalogo);
    font-size: 0.75rem;
    color: var(--tinta-tenue);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  details {
    grid-column: 1 / -1;
    font-size: 0.875rem;
  }

  /* Versalitas mono, como el resto de las acciones secundarias del sistema. */
  summary {
    cursor: pointer;
    font-family: var(--fuente-catalogo);
    font-size: 0.75rem;
    color: var(--tinta-tenue);
  }

  .muestra {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }

  .resto {
    color: var(--tinta-tenue);
  }
</style>
