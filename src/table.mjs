// Reads the text files a seller downloads. Column names and number styles differ between countries and report
// versions, so nothing is guessed: what cannot be read for sure stops with a message the seller can act on.

export class FileProblem extends Error {}

export function decode(bytes) {
  const data = new Uint8Array(bytes);
  if (data[0] === 0x50 && data[1] === 0x4b) {
    throw new FileProblem('This is an Excel file. Open it, choose "Save as", take CSV, and use that file.');
  }
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

const plain = (header) => header.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function readTable(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0];
  const separator = ['\t', ';', ','].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best));
  const [headers = [], ...rows] = splitRows(clean, separator).filter((row) => row.some((cell) => cell !== ''));
  return { headers, names: headers.map(plain), rows };
}

function splitRows(text, separator) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === separator) endCell();
    else if (c === '\n') { endCell(); rows.push(row); row = []; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { endCell(); rows.push(row); }
  return rows;
}

// Returns a function that reads one column from a row. `pattern` is tested against the simplified header.
export function column(table, pattern, label) {
  const at = table.names.findIndex((name) => pattern.test(name));
  if (at >= 0) return (row) => row[at] ?? '';
  if (!label) return null;
  throw new FileProblem(`The column "${label}" is missing. Columns in this file: ${table.headers.slice(0, 12).join(', ')}.`);
}

// 1,234.56 and 1.234,56 are the same amount. One file uses one style, so the whole column decides.
export function moneyReader(values, label) {
  const texts = values.map(bare).filter(Boolean);
  const style = (text) => {
    const dot = text.lastIndexOf('.'), comma = text.lastIndexOf(',');
    if (dot >= 0 && comma >= 0) return dot > comma ? '.' : ',';
    const digitsAfter = /[.,](\d+)$/.exec(text)?.[1].length;
    if (digitsAfter === undefined || digitsAfter === 3) return null;
    return dot >= 0 ? '.' : ',';
  };
  const styles = new Set(texts.map(style).filter(Boolean));
  if (styles.size > 1) throw new FileProblem(`"${label}" mixes 1,234.56 and 1.234,56. Please use one style.`);
  const unclear = texts.find((text) => /[.,]\d{3}$/.test(text));
  if (!styles.size && unclear) throw new FileProblem(`"${label}" has "${unclear}", which could mean two amounts. Please write it with two decimals.`);
  const thousands = styles.has(',') ? /\./g : /,/g;

  return (value) => {
    const text = bare(value);
    if (value.trim() === '') return 0;
    const number = text === '' ? NaN : Number(text.replace(thousands, '').replace(',', '.'));
    if (!Number.isFinite(number)) throw new FileProblem(`"${label}" has "${value}", which is not an amount.`);
    return Math.round(number * 100); // cents, so that sums are exact
  };
}

function bare(value) {
  const text = value.replace(/[\s\u00a0\u202f'’]/g, '').replace(/^([-+(]?)[A-Z]{0,3}[$€£¥₹]?/, '$1').replace(/[$€£¥₹]?[A-Z]{0,3}(\)?)$/, '$1');
  return text.startsWith('(') && text.endsWith(')') ? `-${text.slice(1, -1)}` : text;
}
