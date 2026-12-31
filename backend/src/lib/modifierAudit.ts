import { resolveServerItemPricing } from './pricing';

/** Uses the same validation as checkout without exposing menu names or values. */
export function auditModifierConfiguration(item: { price: unknown; modifiers: unknown }): 'invalid' | 'valid' {
  try {
    resolveServerItemPricing(item, []);
    return 'valid';
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    // A required group rejects an empty selection only after configuration validation.
    if (error.message.startsWith('Select at least ')) return 'valid';
    if (error.message === 'Modifier configuration is invalid. Ask the restaurant to update its menu.' ||
        error.message === 'Modifier price is invalid. Ask the restaurant to update its menu.' ||
        error.message === 'Menu item price is invalid. Ask the restaurant to update its menu.') return 'invalid';
    throw error;
  }
}
