import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditModifierConfiguration } from '../lib/modifierAudit';

test('audit distinguishes missing required selection from invalid configuration', () => {
  assert.equal(auditModifierConfiguration({ price: 100, modifiers: [{ name: 'Size', required: true, options: [{ name: 'Regular', price: 0 }] }] }), 'valid');
  assert.equal(auditModifierConfiguration({ price: 100, modifiers: [{ name: 'Size', maxSelections: 0, options: [{ name: 'Regular', price: 0 }] }] }), 'invalid');
  assert.equal(auditModifierConfiguration({ price: 100, modifiers: '{bad' }), 'invalid');
  assert.equal(auditModifierConfiguration({ price: 100, modifiers: [{ name: 'Flat', price: 4 }] }), 'valid');
  assert.equal(auditModifierConfiguration({ price: 100, modifiers: [{ name: 'Flat', price: -4 }] }), 'invalid');
});
