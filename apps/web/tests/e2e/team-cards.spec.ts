import { expect, test } from '@playwright/test';

const members = [
  {
    name: 'Álvaro Mendoza Marín',
    alias: null,
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/in/alvaro-mendoza-mar%C3%ADn-4202a5327/',
  },
  {
    name: 'Iván Gabriel Rodas Nishio',
    alias: '«Nishix»',
    label: 'Portafolio personal',
    href: 'https://nishix.dev/es/',
  },
  {
    name: 'Piero André Vélez Suárez',
    alias: '«pierovelezzz»',
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/in/piero-velez/',
  },
];

test('las tarjetas de Equipo conservan su presentación y enlaces', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('.team__list > .member');
  await expect(cards).toHaveCount(members.length);

  for (const member of members) {
    const card = cards.filter({ hasText: member.name });
    const heading = card.getByRole('heading', { level: 3 });
    await expect(heading).toBeVisible();
    await expect(heading).toContainText(member.name);
    await expect(heading).toHaveCSS('text-align', 'center');
    await expect(heading).toHaveCSS('align-self', 'end');

    const alias = heading.locator('.member__alias');
    if (member.alias) {
      await expect(alias).toHaveText(member.alias);
      await expect(alias).toHaveCSS('display', 'block');
    } else {
      await expect(alias).toHaveCount(0);
    }

    const link = card.getByRole('link', { name: new RegExp('^' + member.label) });
    await expect(link).toHaveAttribute('href', member.href);
    await expect(link).toHaveCSS('justify-self', 'center');
    await expect(link).toHaveCSS('text-decoration-line', 'none');
    await expect(link).toHaveCSS('color', 'rgb(61, 74, 67)');
    await expect(card).toHaveCSS('row-gap', '8px');
  }
});
