import { describe, expect, it } from 'vitest';
import { historyDays, recordEquipment, stockChange, stockHistory } from '../src/ui/equipmentHistory';
import type { GameState } from '../src/sim';

const at = (hour: number, stock: number) => ({ hour, countries: { AAA: { stockpile: { rifle: stock } } } }) as unknown as GameState;

describe('equipment history', () => {
  it('keeps one sample a day and reports the change', () => {
    recordEquipment(at(0, 100), 'AAA');
    recordEquipment(at(5, 999), 'AAA');
    recordEquipment(at(24, 110), 'AAA');
    recordEquipment(at(48, 130), 'AAA');
    expect(historyDays('AAA')).toBe(3);
    expect(stockHistory('AAA', 'rifle')).toEqual([100, 110, 130]);
    expect(stockChange('AAA', 'rifle', 7)).toBe(30);
  });
  it('starts again when the clock goes back', () => {
    recordEquipment(at(24, 50), 'AAA');
    expect(stockHistory('AAA', 'rifle')).toEqual([50]);
  });
});
