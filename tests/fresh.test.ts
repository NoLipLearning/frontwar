import { describe, expect, it } from 'vitest';
import { stillFresh } from '../src/ui/useFresh';

describe('what the screens keep between redraws', () => {
  const state = {};
  const kept = { key: [state, 'DEU', 3], at: 1000 };
  it('is kept while nothing it is made from changed and it is young', () => {
    expect(stillFresh(kept, [state, 'DEU', 3], 1500, 600)).toBe(true);
  });
  it('is worked out again when old, after an order, and for another country or game', () => {
    expect(stillFresh(null, [state, 'DEU', 3], 1000, 600)).toBe(false);
    expect(stillFresh(kept, [state, 'DEU', 3], 1700, 600)).toBe(false);
    expect(stillFresh(kept, [state, 'DEU', 4], 1100, 600)).toBe(false);
    expect(stillFresh(kept, [state, 'FRA', 3], 1100, 600)).toBe(false);
    expect(stillFresh(kept, [{}, 'DEU', 3], 1100, 600)).toBe(false);
  });
});
