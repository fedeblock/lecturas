<script lang="ts">
  import { page } from '$app/state';
  import { m } from '$lib/paraglide/messages.js';
</script>

<svelte:head><title>{m.ayuda_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.ayuda_titulo()}</h1>
    <p class="bajada">{m.ayuda_bajada({ app: page.data.nombreApp })}</p>
  </div>
</div>

<nav id="temas" class="temas-ayuda" aria-label={m.ayuda_indice()}>
  <a class="tarjeta" href="#correo-ebooks">
    <strong>{m.ayuda_correo_titulo()}</strong>
    <span class="subtitulo">{m.ayuda_correo_resumen()}</span>
  </a>
  <a class="tarjeta" href="#opds">
    <strong>{m.ayuda_opds_titulo()}</strong>
    <span class="subtitulo">{m.ayuda_opds_resumen()}</span>
  </a>
</nav>

<div class="guias-ayuda">
  <section id="correo-ebooks" aria-labelledby="titulo-correo">
    <h2 id="titulo-correo">{m.ayuda_correo_titulo()}</h2>
    <p>{m.ayuda_correo_intro({ app: page.data.nombreApp })}</p>
    <ol>
      <li>{m.ayuda_correo_paso_1()}</li>
      <li>{m.ayuda_correo_paso_2()}</li>
      <li>{m.ayuda_correo_paso_3()}</li>
      <li>{m.ayuda_correo_paso_4()}</li>
    </ol>
    <p>{m.ayuda_correo_direccion()}</p>
    <p class="nota-ayuda">{m.ayuda_correo_confirmacion()}</p>
    <h3>{m.ayuda_correo_kindle_titulo()}</h3>
    <p>{m.ayuda_correo_kindle({ app: page.data.nombreApp })}</p>
    <p><a href="https://digprjsurvey.amazon.co.uk/csad/help/node/G7NECT4B4ZWHQ8WV">{m.ayuda_correo_kindle_fuente()}</a></p>
    <details>
      <summary>{m.ayuda_correo_problemas()}</summary>
      <p>{m.ayuda_correo_no_llega({ app: page.data.nombreApp })}</p>
      <p>{m.ayuda_correo_sin_accion()}</p>
    </details>
    <p class="volver-indice"><a href="#temas">{m.ayuda_volver_indice()}</a></p>
  </section>

  <section id="opds" aria-labelledby="titulo-opds">
    <h2 id="titulo-opds">{m.ayuda_opds_titulo()}</h2>
    <p>{m.ayuda_opds_intro()}</p>
    <aside class="nota-ayuda" aria-label={m.ayuda_opds_disponibilidad_titulo()}>
      <strong>{m.ayuda_opds_disponibilidad_titulo()}</strong>
      <p>{m.ayuda_opds_disponibilidad()}</p>
      <a href="/perfil">{m.ayuda_ir_cuenta()}</a>
    </aside>
    <h3>{m.ayuda_opds_pasos_titulo()}</h3>
    <ol>
      <li>{m.ayuda_opds_paso_1()}</li>
      <li>{m.ayuda_opds_paso_2()}</li>
      <li>{m.ayuda_opds_paso_3()}</li>
      <li>{m.ayuda_opds_paso_4()}</li>
      <li>{m.ayuda_opds_paso_5()}</li>
    </ol>
    <p>{m.ayuda_opds_limites({ app: page.data.nombreApp })}</p>
    <p>{m.ayuda_opds_compatibilidad()}</p>
    <p><a href="https://koreader.rocks/user_guide/">{m.ayuda_opds_fuente()}</a></p>
    <details>
      <summary>{m.ayuda_opds_problemas()}</summary>
      <p>{m.ayuda_opds_red({ app: page.data.nombreApp })}</p>
      <p>{m.ayuda_opds_clave()}</p>
    </details>
    <p class="volver-indice"><a href="#temas">{m.ayuda_volver_indice()}</a></p>
  </section>
</div>

<style>
  .temas-ayuda {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
    gap: var(--espacio-5);
    margin-bottom: var(--espacio-9);
  }

  .guias-ayuda {
    max-width: var(--ancho-lectura);
    margin-inline: auto;
  }

  section { scroll-margin-top: var(--espacio-7); }
  section + section {
    margin-top: var(--espacio-10);
    padding-top: var(--espacio-9);
    border-top: var(--borde);
  }

  li { padding-left: var(--espacio-2); margin-bottom: var(--espacio-5); }
  ol { padding-left: var(--espacio-7); }

  .nota-ayuda {
    background: var(--superficie-hundida);
    border-left: 2px solid var(--linea-fuerte);
    padding: var(--espacio-6);
    margin-block: var(--espacio-7);
  }

  .nota-ayuda strong { display: block; margin-bottom: var(--espacio-3); }
  details { margin-top: var(--espacio-7); }
  details p { margin-top: var(--espacio-5); }
  .volver-indice { margin-top: var(--espacio-7); }
</style>
