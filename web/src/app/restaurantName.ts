// Match the API's display-name rules without trimming or counting UTF-16 units.
export function isValidName(value: unknown): value is string {
  return typeof value === 'string' && /\S/u.test(value) &&
    !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value) && [...value].length <= 120;
}
