import { describe, expect, test } from 'vitest';

import { botDeleteCopy } from '@/hooks/useBotActions';

// Spec 347: a Signal Bot is a hedge DCA container underneath; its delete
// confirmation must not talk about a "hedge bot" or its "legs".
describe('delete confirmation copy', () => {
  test('a Signal Bot gets its own title and plain copy', () => {
    const copy = botDeleteCopy({ kind: 'hedgeDca', signal: true });
    expect(copy.title).toBe('Delete Signal Bot');
    expect(copy.description).not.toMatch(/hedge|legs/i);
  });

  test('hedge and plain bots keep their copy', () => {
    expect(botDeleteCopy({ kind: 'hedgeDca' }).title).toBe('Delete hedge bot');
    expect(botDeleteCopy({ kind: 'hedgeCombo' }).description).toMatch(
      /Both legs/
    );
    expect(botDeleteCopy({ kind: 'dca' }).title).toBe('Delete Bot');
  });
});
