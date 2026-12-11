import { expect, test } from '@playwright/test';

// Fichas del equipo (R10): nombre, título de rol, detalle visual propio y enlace con nombre accesible.
const team = [
  { name: 'Álvaro Mendoza Marín', role: 'Backend e integraciones AWS', tone: 'agua', link: 'LinkedIn', href: 'https://www.linkedin.com/in/alvaro-mendoza-mar%C3%ADn-4202a5327/' },
  { name: 'Iván Gabriel Rodas Nishio', role: 'Frontend y experiencia de Surco', tone: 'oliva', link: 'Portafolio personal', href: 'https://nishix.dev/es/' },
  { name: 'Piero André Vélez Suárez', role: 'Reglas, contratos y pruebas', tone: 'tierra', link: 'LinkedIn', href: 'https://www.linkedin.com/in/piero-velez/' },
];

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem('rastragua.surco.tour', 'done'); } catch { /* sin almacenamiento */ } }); });

test('cada ficha del equipo muestra a quién corresponde cada responsabilidad', async ({ page, isMobile }) => {
  test.skip(isMobile, 'La sección Equipo de la portada no se muestra por debajo de 48rem (Requirement 16.6).');
  await page.goto('/');
  const section = page.getByRole('region', { name: 'KiroLab USAT' });
  await section.scrollIntoViewIfNeeded();
  const cards = section.locator('.member');
  await expect(cards).toHaveCount(3);
  for (const [i, m] of team.entries()) {
    const card = cards.nth(i);
    await expect(card).toHaveClass(new RegExp(`member--${m.tone}`));
    await expect(card.getByRole('heading', { level: 3 })).toContainText(m.name);
    await expect(card.getByText(m.role, { exact: true })).toBeVisible();
    await expect(card.locator('.member__icon')).toBeVisible();
    await expect(card.locator('.member__badge')).toHaveAttribute('aria-hidden', 'true');
    const link = card.getByRole('link', { name: `${m.link} de ${m.name} (se abre en otra pestaña)` });
    await expect(link).toHaveAttribute('href', m.href);
    await expect(link).toHaveAttribute('target', '_blank');
    // offsetHeight no incluye la escala de la animación de aparición («sprout»), que puede estar en curso.
    expect(await link.evaluate(el => (el as HTMLElement).offsetHeight)).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
