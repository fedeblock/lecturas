import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { test, expect } from '@playwright/test';

/*
  El recorrido de quien recibe el correo. El enlace se crea en la base y no se
  manda: ninguna prueba envía correo.
*/
const EMAIL = 'enlace@ejemplo.com';

async function cuentaConEnlace() {
  const sql = postgres(process.env.DATABASE_URL_E2E!, { max: 1 });
  const token = randomBytes(32).toString('base64url');
  try {
    const [{ id: casa }] = await sql`select id from localizacion order by id limit 1`;
    const [{ id }] = await sql`
      insert into usuario (nombre, email, hash_password, rol, localizacion_id)
      values ('Enlace', ${EMAIL}, 'sin-contraseña', 'miembro', ${casa})
      on conflict (email) do update set nombre = excluded.nombre returning id`;
    await sql`
      insert into enlace_acceso (usuario_id, hash_token, expira)
      values (${id}, ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 hour')
      on conflict (usuario_id) do update set hash_token = excluded.hash_token, expira = excluded.expira`;
  } finally {
    await sql.end();
  }
  return token;
}

test('sin sesión se elige la contraseña, se entra con ella y el enlace deja de servir', async ({ page }) => {
  const token = await cuentaConEnlace();
  await page.goto(`/clave/${token}`);
  await expect(page.getByText(EMAIL)).toBeVisible();

  await page.getByLabel('Contraseña nueva').fill('clave-elegida-789');
  await page.getByLabel('Repítela').fill('clave-elegida-789');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();

  await expect(page).toHaveURL(/\/entrar\?clave=guardada/);
  await expect(page.getByText('Contraseña guardada. Ya puedes entrar.')).toBeVisible();
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Contraseña').fill('clave-elegida-789');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/', { timeout: 15_000 });

  await page.context().clearCookies();
  await page.goto(`/clave/${token}`);
  await expect(page.getByText('Este enlace ya no sirve', { exact: false })).toBeVisible();
});
