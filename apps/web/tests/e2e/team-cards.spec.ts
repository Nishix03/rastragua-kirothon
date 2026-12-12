import AxeBuilder from '@axe-core/playwright';
import { expect as baseExpect, test, type Page } from '@playwright/test';

/*
  Fichas del equipo en el panel de Créditos (Requirement 13.2, 13.3, 13.5 y 13.6).
  La portada ya no tiene sección Equipo: el panel se abre desde «Créditos» del pie y desde Configuración.
*/
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 60_000 });

const team = [
  { name: 'Álvaro Mendoza Marín', tone: 'agua', link: 'LinkedIn', href: 'https://www.linkedin.com/in/alvaro-mendoza-mar%C3%ADn-4202a5327/' },
  { name: 'Iván Gabriel Rodas Nishio', tone: 'oliva', link: 'Portafolio personal', href: 'https://nishix.dev/es/' },
  { name: 'Piero André Vélez Suárez', tone: 'tierra', link: 'LinkedIn', href: 'https://www.linkedin.com/in/piero-velez/' },
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('rastragua.surco.tour', 'done'); sessionStorage.setItem('rastragua.intro', '1'); } catch { /* sin almacenamiento */ }
  });
});

const credits = (page: Page) => page.getByRole('dialog', { name: /Créditos/ });
const consoleGear = (page: Page) =>
  page.locator((page.viewportSize()?.width ?? 1280) < 768 ? 'header.brandbar' : '.parcel-console').getByRole('button', { name: 'Configuración' });

test('la portada ya no tiene la sección Equipo ni enlaces a su ancla', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-team], section.team, #equipo')).toHaveCount(0);
  await expect(page.locator('a[href="#equipo"]')).toHaveCount(0);
  // El panel sigue en la página, cerrado.
  await expect(page.locator('dialog#creditos')).toHaveCount(1);
  await expect(credits(page)).toBeHidden();
});

test('«Créditos» del pie abre el panel con las tres fichas y devuelve el foco al cerrar con Escape', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Por debajo de 48rem no hay pie (Requirement 16.6): los Créditos se abren desde Configuración.');
  await page.goto('/');
  const footerLink = page.locator('footer').getByRole('link', { name: 'Créditos' });
  await footerLink.scrollIntoViewIfNeeded();
  await expect(footerLink).toHaveAttribute('aria-expanded', 'false');
  await footerLink.click();
  const dialog = credits(page);
  await expect(dialog).toBeVisible();
  await expect(footerLink).toHaveAttribute('aria-expanded', 'true');
  // Abrir el panel no cambia la URL.
  expect(new URL(page.url()).hash).toBe('');

  // Surco saluda dentro del panel con su estado «saludo».
  const surco = dialog.locator('[data-credits-surco]');
  await expect(surco).toHaveAttribute('data-state', 'saludo');
  await expect(surco).toHaveAttribute('aria-hidden', 'true');
  await expect(surco.locator('img')).toHaveAttribute('src', /surco-chat-24\.webp$/);

  const cards = dialog.locator('.member');
  await expect(cards).toHaveCount(3);
  for (const [i, m] of team.entries()) {
    const card = cards.nth(i);
    await expect(card).toHaveClass(new RegExp(`member--${m.tone}`));
    await expect(card.getByRole('heading', { level: 4 })).toContainText(m.name);
    await expect(card.getByRole('heading', { level: 4 })).toHaveCSS('text-align', 'center');
    const link = card.getByRole('link', { name: `${m.link} de ${m.name} (se abre en otra pestaña)` });
    await expect(link).toHaveCSS('justify-content', 'center');
    await expect(link).toHaveCSS('justify-self', 'stretch');
    await expect(link).toHaveAttribute('href', m.href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  }

  await expect(cards.first().getByText('Dueño de Novvin', { exact: true })).toBeVisible();

  // Portafolio de Iván: nueva pestaña con aviso accesible.
  const portfolio = dialog.getByRole('link', { name: 'Portafolio personal de Iván Gabriel Rodas Nishio (se abre en otra pestaña)' });
  await expect(portfolio).toHaveAttribute('href', 'https://nishix.dev/es/');
  await expect(portfolio).toHaveAttribute('target', '_blank');
  await expect(cards.nth(1).locator('.member__art')).toHaveAttribute('src', '/team/nx.png');
  const linkedIn = dialog.getByRole('link', { name: /LinkedIn de Iván Gabriel Rodas Nishio/ });
  await expect(linkedIn).toHaveAttribute('href', 'https://www.linkedin.com/in/iv%C3%A1n-rodas-18b3503a1/');
  await expect(linkedIn).toHaveAttribute('rel', /noopener/);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(footerLink).toBeFocused();
  await expect(footerLink).toHaveAttribute('aria-expanded', 'false');
});

test('desde Configuración: 7 servicios de AWS, 7 tecnologías con logos decorativos y foco devuelto', async ({ page }) => {
  await page.goto('/#consola');
  await expect(page.getByRole('heading', { name: 'Lluvias intensas en Lambayeque' })).toBeVisible();
  await consoleGear(page).click();
  const settings = page.getByRole('dialog', { name: 'Configuración' });
  await settings.getByRole('button', { name: /Créditos/ }).click();
  await expect(settings).toBeHidden();
  const dialog = credits(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.member')).toHaveCount(3);

  for (const group of ['Servicios de AWS', 'Tecnologías']) {
    const items = dialog.getByRole('region', { name: new RegExp(group) }).locator('.credits__tech');
    await expect(items).toHaveCount(7);
    for (let i = 0; i < 7; i++) {
      const item = items.nth(i);
      expect((await item.getByRole('heading', { level: 4 }).innerText()).trim()).not.toBe('');
      await expect(item.locator('.credits__logo')).toHaveAttribute('aria-hidden', 'true');
      await expect(item.locator('.credits__logo svg')).toHaveCount(1);
    }
  }

  // Sin infracciones serias ni críticas dentro del panel abierto.
  const results = await new AxeBuilder({ page }).include('#creditos').analyze();
  const serious = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(consoleGear(page)).toBeFocused();
});
