import { test, expect } from '@playwright/test';
test('gestiona claves de lectores y solo muestra el secreto al crearlo', async ({page}, testInfo) => {
  await page.goto('/entrar'); await page.getByLabel('Email').fill('opds-perfil@ejemplo.com'); await page.getByLabel('Contraseña').fill('secreto123'); await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page).toHaveURL('/'); await page.goto('/perfil'); await page.waitForLoadState('networkidle');
  await page.screenshot({path:testInfo.outputPath('perfil-escritorio.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('perfil-movil.png'),fullPage:true});
  await page.setViewportSize({width:320,height:844});
  const limites = await page.getByLabel('Nombre del dispositivo').evaluate(n => {
    const campo = n.getBoundingClientRect();
    const panel = n.closest('.ops')!.getBoundingClientRect();
    return { campoDerecha: campo.right, panelDerecha: panel.right };
  });
  expect(limites.campoDerecha, 'el campo de dispositivo queda recortado a 320px').toBeLessThanOrEqual(limites.panelDerecha);
  await page.setViewportSize({width:1280,height:900});
  await expect(page.getByRole('link',{name:/\/opds$/})).toBeVisible();
  await page.getByLabel('Nombre del dispositivo').fill('Kobo de prueba'); await page.getByRole('button',{name:'Crear clave'}).click();
  const campo=page.getByLabel('Clave del dispositivo'); await expect(campo).toBeVisible();
  expect(await campo.inputValue()).toMatch(/^opds_/);
  await page.reload(); await page.waitForLoadState('networkidle'); await expect(campo).toHaveCount(0);
  await expect(page.locator('.opds-dispositivo').filter({hasText:'Kobo de prueba'})).toBeVisible();
  await page.getByLabel('Nombre del dispositivo').fill('Kindle de prueba'); await page.getByRole('button',{name:'Crear clave'}).click();
  await expect(campo).toBeVisible();
  await page.locator('.opds-dispositivo').filter({hasText:'Kobo de prueba'}).getByRole('button',{name:'Revocar'}).click();
  await expect(page.locator('.opds-dispositivo').filter({hasText:'Kobo de prueba'})).toHaveCount(0);
  await expect(page.locator('.opds-dispositivo').filter({hasText:'Kindle de prueba'})).toBeVisible();
});
