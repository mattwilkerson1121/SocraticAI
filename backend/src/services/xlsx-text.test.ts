import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { extractXlsxText } from './xlsx-text';

async function workbook(files: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, contents] of Object.entries(files)) {
    zip.file(name, contents);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('extractXlsxText', () => {
  it('keeps numeric cells when the sheet also has shared-string headers', async () => {
    const bytes = await workbook({
      'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2">
          <si><t>Revenue</t></si>
          <si><t>Cost</t></si>
        </sst>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="s"><v>0</v></c>
              <c r="B1" t="s"><v>1</v></c>
            </row>
            <row r="2">
              <c r="A2"><v>1000</v></c>
              <c r="B2"><v>250.5</v></c>
            </row>
          </sheetData>
        </worksheet>`,
    });

    const text = await extractXlsxText(bytes);

    expect(text).toContain('Revenue');
    expect(text).toContain('Cost');
    expect(text).toContain('1000');
    expect(text).toContain('250.5');
    expect(text.split('\n')[1]).toBe('1000\t250.5');
  });

  it('resolves rich-text shared strings by item index and still reads numbers', async () => {
    const bytes = await workbook({
      'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2">
          <si><r><t>Hello</t></r><r><t xml:space="preserve"> World</t></r></si>
          <si><t>Note</t></si>
        </sst>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="s"><v>1</v></c>
              <c r="B1"><v>42</v></c>
            </row>
          </sheetData>
        </worksheet>`,
    });

    const text = await extractXlsxText(bytes);

    expect(text).toBe('Note\t42');
    expect(text).not.toContain('Hello');
  });

  it('reads a numbers-only sheet that has no shared string table', async () => {
    const bytes = await workbook({
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1"><c r="A1"><v>42</v></c></row>
          </sheetData>
        </worksheet>`,
    });

    expect(await extractXlsxText(bytes)).toBe('42');
  });

  it('decodes escaped shared strings and inline strings', async () => {
    const bytes = await workbook({
      'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <si><t>A &amp; B</t></si>
        </sst>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="s"><v>0</v></c>
              <c r="B1" t="inlineStr"><is><t>Q&amp;A</t></is></c>
            </row>
          </sheetData>
        </worksheet>`,
    });

    expect(await extractXlsxText(bytes)).toBe('A & B\tQ&A');
  });

  it('rejects a workbook with no readable cells', async () => {
    const bytes = await workbook({
      'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData></sheetData>
        </worksheet>`,
    });

    await expect(extractXlsxText(bytes)).rejects.toThrow('No extractable text');
  });
});
