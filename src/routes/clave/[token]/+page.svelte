<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  let { data, form } = $props();
</script>

<svelte:head><title>{m.clave_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="entrar">
  <h1>{m.clave_titulo()}</h1>
  {#if data.valido}
    <p class="subtitulo">{m.clave_para({ email: data.email ?? '' })}</p>
    <form method="POST" use:enhance>
      <label for="nueva">{m.clave_campo_nueva()}</label>
      <input id="nueva" name="nueva" type="password" minlength={data.minimoPassword} required
        autocomplete="new-password" />

      <label for="repetida">{m.clave_campo_repetir()}</label>
      <input id="repetida" name="repetida" type="password" minlength={data.minimoPassword} required
        autocomplete="new-password" />

      {#if form?.error}<p class="error">{form.error}</p>{/if}
      <button type="submit" class="bloque">{m.clave_boton()}</button>
    </form>
  {:else}
    <p>{m.clave_enlace_invalido()}</p>
    <p><a href="/entrar">{m.entrar_titulo()}</a></p>
  {/if}
</div>
