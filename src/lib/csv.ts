/** Quote a CSV cell and keep spreadsheet apps from executing seller-entered text. */
export function csvCell(value: string): string {
  const safe = /^[\t\r\n]|^\s*[=+@-]/u.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
