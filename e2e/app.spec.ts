import { expect, test } from '@playwright/test';

test('la primera vez muestra la bienvenida y puede cargar datos de ejemplo', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('ion-title').first()).toContainText('Mis mascotas');
  await expect(page.locator('app-mis-mascotas')).toContainText('Te damos la bienvenida a Huellitas');
  await page.getByText('Probar con datos de ejemplo').click();
  await expect(page.locator('app-mis-mascotas')).toContainText('Toby');
});
