import JSZip from 'jszip';

/**
 * Bytes JSZip can open. Storage downloads are Blobs; callers may also pass a Buffer.
 */
export type XlsxBytes = Buffer | ArrayBuffer | Uint8Array | Blob;

function decodeXml(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, digits: string) => safeCodePoint(Number(digits)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function safeCodePoint(codePoint: number): string {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
    return '';
  }
  return String.fromCodePoint(codePoint);
}

/**
 * One entry per `<si>`, including empty items, so worksheet `t="s"` indexes stay aligned.
 * Rich-text runs inside a single item are one string, not separate table entries.
 */
function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];

  const strings: string[] = [];
  for (const item of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const body = item[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, '');
    const parts = [...body.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((match) => decodeXml(match[1]));
    strings.push(parts.join(''));
  }
  return strings;
}

function cellText(attrs: string, inner: string, sharedStrings: string[]): string {
  const type = attrs.match(/\bt="([^"]+)"/)?.[1];

  if (type === 's') {
    const raw = inner.match(/<v[^>]*>([^<]*)<\/v>/)?.[1];
    const index = raw === undefined ? Number.NaN : Number(raw.trim());
    if (!Number.isInteger(index) || index < 0) return '';
    return sharedStrings[index] ?? '';
  }

  if (type === 'inlineStr') {
    return [...inner.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((match) => decodeXml(match[1])).join('');
  }

  const raw = inner.match(/<v[^>]*>([^<]*)<\/v>/)?.[1];
  return raw === undefined ? '' : decodeXml(raw);
}

/**
 * Read worksheet cells in sheet order.
 * Excel stores labels in shared strings and numbers (and dates) as `<v>` values.
 * Reading only sharedStrings.xml drops every numeric cell whenever the sheet has any text.
 */
export async function extractXlsxText(data: XlsxBytes): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const sharedStrings = parseSharedStrings(sharedXml);

  const sheets = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => {
      const sheetNumber = (name: string) => Number(name.match(/sheet(\d+)\.xml$/)?.[1] ?? 0);
      return sheetNumber(a) - sheetNumber(b);
    });

  const lines: string[] = [];
  for (const sheetName of sheets) {
    const xml = await zip.file(sheetName)?.async('string');
    if (!xml) continue;

    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const values: string[] = [];
      for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        values.push(cellText(cell[1], cell[2], sharedStrings).trim());
      }
      if (values.some((value) => value.length > 0)) {
        lines.push(values.join('\t'));
      }
    }
  }

  let content = lines.join('\n').trim();
  if (!content) {
    content = sharedStrings
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
      .join(' ')
      .trim();
  }

  if (!content) {
    throw new Error('No extractable text');
  }

  return content;
}
