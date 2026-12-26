import { ListingInputError } from '../marketplace.errors';
import {
  normalizeTechnicalSpecs,
  technicalSpecsToJson,
} from './listing-technical-specs';

function expectInvalid(value: unknown) {
  try {
    normalizeTechnicalSpecs(value);
  } catch (error) {
    expect(error).toBeInstanceOf(ListingInputError);
    expect((error as ListingInputError).code).toBe('TECHNICAL_SPECS_INVALID');
    return;
  }
  throw new Error('expected invalid technical specs');
}

describe('normalizeTechnicalSpecs', () => {
  it('normalizes the fixed key set and trims values', () => {
    const result = normalizeTechnicalSpecs({
      engine: '  ۲.۰ لیتر توربو ',
      hp: ' 255 ',
      cylinders: '',
      features: [' کروز کنترل ', 'دوربین', 'کروز کنترل'],
    });
    expect(result).toEqual({
      engine: '۲.۰ لیتر توربو',
      hp: '255',
      features: ['کروز کنترل', 'دوربین'],
    });
    expect(technicalSpecsToJson(result)).toEqual(result);
  });

  it('returns null for absent or empty bags', () => {
    expect(normalizeTechnicalSpecs(null)).toBeNull();
    expect(normalizeTechnicalSpecs(undefined)).toBeNull();
    expect(normalizeTechnicalSpecs({})).toBeNull();
    expect(normalizeTechnicalSpecs({ engine: '  ' })).toBeNull();
    expect(technicalSpecsToJson(null)).toBeNull();
  });

  it('rejects unknown keys and arbitrary JSON shapes', () => {
    expectInvalid({ unknownKey: 'x' });
    expectInvalid([]);
    expectInvalid('engine');
    expectInvalid({ engine: { nested: true } });
    expectInvalid({ engine: 1200 });
    expectInvalid({ features: 'not-array' });
    expectInvalid({ features: ['ok', 3] });
    expectInvalid({ features: ['ok', '   '] });
  });

  it('rejects oversized strings, feature arrays and feature items', () => {
    expectInvalid({ engine: 'ا'.repeat(81) });
    expectInvalid({ features: Array.from({ length: 31 }, (_, i) => `f${i}`) });
    expectInvalid({ features: ['ف'.repeat(81)] });
  });
});
