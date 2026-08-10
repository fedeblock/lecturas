<script lang="ts">
  import { m } from '$lib/paraglide/messages.js';
  /**
   * El único gráfico que se permite el sistema: una raya de 3px.
   *
   * Sin anillos, sin animación de llenado, sin «¡casi lo terminás!». Solo
   * aparece en una lectura en curso.
   *
   * Con `paginas` dice la página real —«pág. 470 de 736»— y no el porcentaje:
   * §6 del handout pide eso explícitamente, porque quien retoma un libro
   * busca por dónde iba, no una cifra abstracta. Sin `paginas` cae al
   * porcentaje, que es lo que pasa hoy con las 1825 ediciones: Calibre no
   * trae el número de páginas y la columna está vacía.
   */
  let {
    pct = 0,
    paginas = null
  }: {
    pct?: number;
    paginas?: number | null;
  } = $props();

  const v = $derived(Math.max(0, Math.min(100, Math.round(pct))));
  const etiqueta = $derived(
    paginas
      ? m.progreso_pagina_de({ n: Math.round((v / 100) * paginas), total: paginas })
      : `${v}%`
  );
</script>

<div class="progreso">
  <div class="barra"><div class="hecho" style="width:{v}%"></div></div>
  <span class="cifra">{etiqueta}</span>
</div>

<style>
  .progreso {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .barra {
    flex: 1;
    height: 3px;
    background: var(--linea);
    border-radius: 2px;
    overflow: hidden;
  }

  .hecho {
    height: 100%;
    background: var(--acento);
  }

  /* La cifra va siempre al lado de la raya: el color nunca puede ser el único
     portador de la información. */
  .cifra {
    flex: none;
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    letter-spacing: var(--letra-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }
</style>
