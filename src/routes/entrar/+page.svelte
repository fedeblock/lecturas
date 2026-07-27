<script lang="ts">
  import { enhance } from '$app/forms';
  let { form } = $props();
</script>

<svelte:head><title>Entrar · Lecturas</title></svelte:head>

<main class="entrar">
  <h1>Lecturas</h1>
  <form method="POST" use:enhance>
    <label for="email">Email</label>
    <input id="email" name="email" type="email" value={form?.email ?? ''} required autocomplete="username" />

    <label for="password">Contraseña</label>
    <input id="password" name="password" type="password" required autocomplete="current-password" />

    {#if form?.error}<p class="error">{form.error}</p>{/if}
    <button type="submit">Entrar</button>
  </form>
</main>
