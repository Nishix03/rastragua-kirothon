import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AVATAR_ASSETS, SurcoAvatar } from '../src/features/assistant/SurcoAvatar';

afterEach(cleanup);

it('el estado greeting usa el arte surco-saludo', () => {
  expect(AVATAR_ASSETS.greeting.src).toBe('/assistant/surco-saludo-256.webp');
  expect(AVATAR_ASSETS.greeting.srcSet).toContain('/assistant/surco-saludo-512.webp 512w');
  const { container } = render(<SurcoAvatar mood="greeting" size={56} />);
  expect(container.querySelector('.sv-avatar--greeting')).not.toBeNull();
  expect(container.querySelector('img[data-art="greeting"]')).toHaveAttribute('src', '/assistant/surco-saludo-256.webp');
});

it('cubre los siete estados del arte nuevo', () => {
  expect(Object.keys(AVATAR_ASSETS).sort()).toEqual(['blink', 'explaining', 'greeting', 'idle', 'success', 'thinking', 'warning']);
});

it('no pinta la capa de agua ni la sombra de contacto: el arte trae su propio surco', () => {
  const { container } = render(<SurcoAvatar mood="thinking" size={56} />);
  expect(container.querySelector('.sv-avatar__water, .sv-avatar__ripples, .sv-avatar__drops, .sv-avatar__sparks, .sv-avatar__shadow')).toBeNull();
  expect(container.querySelector('.sv-avatar__float')).not.toBeNull();
});
