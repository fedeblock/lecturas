<script lang="ts">
  import { enhance } from '$app/forms';
  let { form } = $props();
</script>

<svelte:head><title>Entrar · BlockReads</title></svelte:head>

<div class="entrar">
  <h1>BlockReads</h1>
  <form method="POST" use:enhance>
    <label for="email">Email</label>
    <input id="email" name="email" type="email" value={form?.email ?? ''} required autocomplete="username" />

    <label for="password">Contraseña</label>
    <input id="password" name="password" type="password" required autocomplete="current-password" />

    {#if form?.error}<p class="error">{form.error}</p>{/if}
    <!-- `bloque` porque esta pantalla ES el formulario: es el único caso que
         el sistema admite a ancho completo. -->
    <button type="submit" class="bloque">Entrar</button>
  </form>
</div>
