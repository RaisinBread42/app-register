import {describe, expect, it} from 'vitest';
import {APP_KINDS, PRODUCT_NAME, ROUTES} from './constants';

describe('product skeleton constants', () => {
  it('names the product App Register for the home experience', () => {
    expect(PRODUCT_NAME).toBe('App Register');
    expect(ROUTES.home).toBe('/');
  });

  it('lists the seven app kinds (the four MVP software kinds, then [96] infrastructure, physical and interface) without duplicates', () => {
    expect(APP_KINDS).toEqual([
      'saas',
      'in_house',
      'citizen_built',
      'vendor_service',
      'infrastructure',
      'physical',
      'interface',
    ]);
    expect(new Set(APP_KINDS).size).toBe(APP_KINDS.length);
  });
});
