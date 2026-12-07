import { expect, it } from "vitest";
import { csvCell } from "~/lib/csv";

it("quotes commas and quotes, and renders spreadsheet formula prefixes as text", () => {
  expect(csvCell('Aba, "NG"')).toBe('"Aba, ""NG"""');
  for (const value of ["=1+1", " +2", "@SUM(A1)", "-2", "\ttext", "\n=1"]) {
    expect(csvCell(value)).toBe(`"'${value}"`);
  }
});
