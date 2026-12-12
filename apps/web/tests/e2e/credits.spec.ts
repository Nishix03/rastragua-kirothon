import { expect as baseExpect, test, type Page } from '@playwright/test';

// Créditos (Requirement 13.1–13.5): se abren desde Configuración, muestran el equipo y las tecnologías, y devuelven el foco.
const expect = baseExpect.configure({ timeout: 15_000 });

const team = [
  { name: 'Álvaro Mendoza Marín', role: 'Backend e integraciones AWS', link: 'LinkedIn' },
  { name: 'Iván Gabriel Rodas Nishio', role: 'Frontend y experiencia de Surco', link: 'Portafolio personal' },
  { name: 'Piero André Vélez Suárez', role: 'Reglas, contratos y pruebas', link: 'LinkedIn' },
];

test.beforeEach(async ({ page }) => {
  // Sin guía de bienvenida ni intro: la prueba se centra en los Créditos.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('rastragua.surco.tour', 'done');
      sessionStorage.setItem('rastragua.intro', '1');
    } catch {
      /* sin almacenamiento */
    }
  });
});

// Engranaje: en escritorio, el de la cabecera de la consola; en pantalla pequeña, el de la barra de marca (el único visible).
const consoleGear = (page: Page) =>
  page.locator((page.viewportSize()?.width ?? 1280) < 768 ? 'header.brandbar' : '.parcel-console').getByRole('button', { name: 'Configuración' });
const credits = (page: Page) => page.getByRole('dialog', { name: /Créditos/ });

async function openCredits(page: Page) {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await consoleGear(page).click();
  const settings = page.getByRole('dialog', { name: 'Configuración' });
  await settings.getByRole('button', { name: /Créditos/ }).click();
  await expect(settings).toBeHidden();
  await expect(credits(page)).toBeVisible();
  return credits(page);
}

test('se abren desde Configuración con el equipo, 7 servicios de AWS y 7 tecnologías', async ({ page }) => {
  const dialog = await openCredits(page);
  await expect(dialog.getByRole('heading', { name: 'KiroLab USAT', level: 2 })).toBeVisible();
  await expect(dialog.getByText('El nombre del equipo no implica ninguna alianza institucional.', { exact: false })).toBeVisible();

  // Equipo: tres fichas con nombre, rol y enlace con nombre accesible.
  const cards = dialog.locator('.member');
  await expect(cards).toHaveCount(3);
  for (const [i, m] of team.entries()) {
    const card = cards.nth(i);
    await expect(card.getByRole('heading', { name: new RegExp(m.name) })).toBeVisible();
    await expect(card.getByText(m.role, { exact: true })).toBeVisible();
    await expect(card.getByRole('link', { name: `${m.link} de ${m.name} (se abre en otra pestaña)` })).toHaveAttribute('target', '_blank');
  }

  // Tecnologías: nombre visible en texto y logo decorativo (aria-hidden) con un SVG dentro.
  for (const group of ['Servicios de AWS', 'Tecnologías']) {
    const section = dialog.getByRole('region', { name: new RegExp(group) });
    const items = section.locator('.credits__tech');
    await expect(items).toHaveCount(7);
    for (let i = 0; i < 7; i++) {
      const item = items.nth(i);
      await expect(item.getByRole('heading', { level: 4 })).toBeVisible();
      expect((await item.getByRole('heading', { level: 4 }).innerText()).trim()).not.toBe('');
      const logo = item.locator('.credits__logo');
      await expect(logo).toHaveAttribute('aria-hidden', 'true');
      await expect(logo.locator('svg')).toBeVisible();
    }
  }
  await expect(dialog.getByText('Logos: fuentes y licencias en el código.')).toBeVisible();
});

test('Escape cierra los créditos y devuelve el foco al engranaje', async ({ page }) => {
  const dialog = await openCredits(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(consoleGear(page)).toBeFocused();
});
