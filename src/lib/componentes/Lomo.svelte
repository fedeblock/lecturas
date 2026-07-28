<script lang="ts">
  /**
   * Un libro visto de lomo, con el título en vertical.
   *
   * Es el sustituto de la portada cuando la edición no tiene ninguna. El
   * sistema de diseño lo pide explícitamente en vez de un marcador genérico:
   * el placeholder de Calibre es un libro rojo idéntico para todos y no dice
   * nada; un lomo con el título compuesto sí. Antes acá había un emoji, que
   * rompía dos reglas duras a la vez — «cero emoji» y «sin portadas
   * inventadas».
   *
   * El ANCHO sale de las páginas de la edición (22–46px), para que un estante
   * distinga de un vistazo un tomo de una novela corta.
   *
   * ⚠️ Hoy `edicion.paginas` está vacío en las 1825 ediciones: Calibre no lo
   * trae. Así que todos los lomos salen del mismo ancho hasta que el
   * importador CSV lo llene — el dato sí viene en los export de Goodreads.
   * Cuando eso pase, esto empieza a variar solo, sin tocar nada acá.
   */
  let {
    titulo,
    autor = null,
    paginas = null,
    alto = 132,
    estado = null
  }: {
    titulo: string;
    autor?: string | null;
    paginas?: number | null;
    alto?: number;
    estado?: 'prestado' | 'terminado' | null;
  } = $props();

  const ancho = $derived(Math.round(Math.max(22, Math.min(46, 22 + ((paginas ?? 300) / 900) * 24))));

  // La banda de abajo es el estado. Sin estado no hay banda: un libro
  // pendiente no necesita señal.
  const banda = $derived(
    estado === 'prestado'
      ? 'var(--estado-prestado)'
      : estado === 'terminado'
        ? 'var(--estado-disponible)'
        : 'transparent'
  );
</script>

<span
  class="lomo"
  style="width:{ancho}px; height:{alto}px"
  title={autor ? `${titulo} — ${autor}` : titulo}
>
  <span class="titulo" style="max-height:{alto - 22}px">{titulo}</span>
  <span class="banda" style="background:{banda}"></span>
</span>

<style>
  .lomo {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 8px 0 0;
    border: var(--borde-marcado);
    /* 1px, no --radio: un lomo de papel no tiene esquinas de cartón. */
    border-radius: 1px;
    background: var(--superficie-ficha);
    color: var(--texto-cuerpo);
    overflow: hidden;
    transition: var(--transicion-props);
  }

  .titulo {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
    font-family: var(--fuente-titulo);
    font-size: 11.5px;
    font-weight: var(--peso-semi);
    line-height: 1.1;
    letter-spacing: -0.005em;
    overflow: hidden;
    text-align: left;
  }

  .banda {
    width: 100%;
    height: 4px;
    flex: none;
  }
</style>
