// Writes Excel files (.xlsx) with native charts, without a library: an xlsx is a zip of XML files.
// Text is always written as text, so an answer that starts with "=" never runs as a formula.
// Pure functions: no DOM, no network.
import { LOCALE, tx } from './i18n.js';

/* ---------- zip ---------- */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
const deflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

// Little-endian fields, each [size in bytes, value].
function record(...fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((t, [size]) => t + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

// files: [[path, text]].
async function zip(files, type) {
  const utf8 = new TextEncoder();
  const body = [];
  const directory = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = utf8.encode(path);
    const raw = utf8.encode(text);
    const data = await deflate(raw);
    // version 2.0, UTF-8 names, deflate, time 00:00, date 1980-01-01, checksum, sizes, name length, no extras
    const common = [[2, 20], [2, 0x800], [2, 8], [2, 0], [2, 0x21], [4, crc32(raw)], [4, data.length], [4, raw.length], [2, name.length], [2, 0]];
    body.push(record([4, 0x04034b50], ...common), name, data);
    directory.push(record([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), name);
    offset += 30 + name.length + data.length;
  }
  const size = directory.reduce((t, part) => t + part.length, 0);
  return new Blob([...body, ...directory, record([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0])], { type });
}

/* ---------- XML ---------- */
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';
const MIME = 'application/vnd.openxmlformats-officedocument';
const MAX_TEXT = 32767; // Excel refuses a file with a longer cell

// Characters that XML does not allow would make the whole file unreadable.
const clean = (text) => String(text).toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
const escape = (text) => clean(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cellText = (text) => { const t = clean(text).replace(/\r\n?/g, '\n'); return escape(t.length > MAX_TEXT ? tx`${t.slice(0, MAX_TEXT - 10)} [cortado]` : t).replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_'); };

export function columnName(i) {
  return (i >= 26 ? columnName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
}

// Excel counts days from 1899-12-30. It has no dates before 1900, and shows those before March 1900 a day off.
function serial(iso) {
  const days = Date.parse(`${iso.slice(0, 10)}T${iso.slice(11, 19) || '00:00:00'}Z`) / 86400000 + 25569;
  return days >= 61 ? days : null;
}

/* ---------- cells ---------- */
// The order is the style number in the file: [font, fill, number format, alignment].
const STYLES = {
  plain: [0, 0, 0, ''],
  head: [1, 2, 0, '<alignment vertical="top" wrapText="1"/>'],
  title: [1, 0, 0, ''],
  section: [2, 0, 0, ''],
  note: [3, 0, 0, ''],
  wrap: [0, 0, 0, '<alignment vertical="top" wrapText="1"/>'],
  percent: [0, 0, 164, ''],
  mirror: [0, 0, 165, ''],
  day: [0, 0, 166, '<alignment horizontal="left"/>'],
  time: [0, 0, 167, '<alignment horizontal="left"/>'],
};
const styleNumber = (name = 'plain') => Object.keys(STYLES).indexOf(name);
const FORMATS = ['0.0%', '#,##0;#,##0', 'yyyy\\-mm\\-dd', 'yyyy\\-mm\\-dd\\ hh:mm'];

const STYLESHEET = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="${FORMATS.length}">${FORMATS.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escape(f)}"/>`).join('')}</numFmts>`
  + `<fonts count="4">${['<sz val="11"/><name val="Calibri"/>', '<b/><sz val="11"/><name val="Calibri"/>', '<b/><sz val="16"/><color rgb="FFB35C0F"/><name val="Calibri"/>', '<sz val="10"/><color rgb="FF6F665D"/><name val="Calibri"/>'].map((f) => `<font>${f}</font>`).join('')}</fonts>`
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF6EFEA"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="${Object.keys(STYLES).length}">${Object.values(STYLES).map(([font, fill, format, align]) => `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1">${align}</xf>`).join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// A cell is a number, a text, { date: 'YYYY-MM-DD' or 'YYYY-MM-DD hh:mm:ss' }, or { v, s } with a style.
function cellXml(cell, ref) {
  let value = cell;
  let style;
  if (cell && typeof cell === 'object') {
    ({ v: value, s: style } = cell);
    if (cell.date) {
      value = serial(cell.date) ?? cell.date;
      if (typeof value === 'number') style = cell.date.length > 10 ? 'time' : 'day';
    }
  }
  if (value === null || value === undefined || value === '') return '';
  const s = styleNumber(style);
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}" s="${s}"><v>${value}</v></c>`;
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
}

/* ---------- charts ---------- */
const text = (size, bold) => `<a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold}"/></a:pPr>`;
const fill = (color) => `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr>`;
const points = (values) => `<c:ptCount val="${values.length}"/>${values.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${escape(v)}</c:v></c:pt>`)).join('')}`;

// chart: { title, kind: 'bar' (horizontal), 'column' or 'pyramid', first, last (rows, from 0), labels (texts),
// series: [{ column, name, color, values }], format }. Labels are in column A.
function chartXml(chart, sheetName) {
  const { title, kind, first, last, labels, series, format = '#,##0' } = chart;
  const sheet = `'${sheetName.replace(/'/g, "''")}'`;
  const range = (column) => escape(`${sheet}!$${columnName(column)}$${first + 1}:$${columnName(column)}$${last + 1}`);
  const flat = kind !== 'column';
  const body = series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${escape(s.name)}</c:v></c:tx>${fill(s.color)}<c:invertIfNegative val="0"/>`
    + (kind === 'column' && labels.length > 31 ? '' : `<c:dLbls><c:numFmt formatCode="${escape(format)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`)
    + `<c:cat><c:strRef><c:f>${range(0)}</c:f><c:strCache>${points(labels)}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>${range(s.column)}</c:f><c:numCache><c:formatCode>General</c:formatCode>${points(s.values)}</c:numCache></c:numRef></c:val></c:ser>`).join('');
  return `${HEAD}<c:chartSpace xmlns:c="${DRAWING}/chart" xmlns:a="${DRAWING}/main" xmlns:r="${OFFICE}"><c:roundedCorners val="0"/><c:chart>`
    + `<c:title><c:tx><c:rich>${text(1100, 1)}<a:r><a:rPr lang="${LOCALE}" sz="1100" b="1"/><a:t>${escape(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    + `<c:plotArea><c:layout/><c:barChart><c:barDir val="${flat ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${body}<c:gapWidth val="${kind === 'pyramid' ? 15 : 50}"/>${kind === 'pyramid' ? '<c:overlap val="100"/>' : ''}<c:axId val="1"/><c:axId val="2"/></c:barChart>`
    + `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="${kind === 'bar' ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${flat ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:crossAx val="2"/><c:crosses val="autoZero"/></c:catAx>`
    + `<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/>${kind === 'pyramid' ? '' : '<c:min val="0"/>'}</c:scaling><c:delete val="1"/><c:axPos val="${flat ? 'b' : 'l'}"/><c:numFmt formatCode="${escape(format)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx></c:plotArea>`
    + `${series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : ''}<c:plotVisOnly val="0"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}

const PIXEL = 9525; // EMU, the unit of drawings
const anchor = (c, i) => `<xdr:oneCellAnchor><xdr:from><xdr:col>${c.column}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${c.width * PIXEL}" cy="${c.height * PIXEL}"/>`
  + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${tx`Gráfico ${i + 1}`}" descr="${escape(c.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${DRAWING}/chart"><c:chart xmlns:c="${DRAWING}/chart" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;

/* ---------- workbook ---------- */
// Excel allows 31 characters, without []:*?/\ and without repeating a name.
function sheetNames(wanted) {
  const used = new Set(['history']); // reserved by Excel
  return wanted.map((name) => {
    const base = clean(name).replace(/[[\]:*?/\\\s]+/g, ' ').replace(/^[\s']+|[\s']+$/g, '') || tx`Folha`;
    let out = base.slice(0, 31).trim();
    for (let n = 2; used.has(out.toLowerCase()); n++) out = `${base.slice(0, 27).trim()} ${n}`;
    used.add(out.toLowerCase());
    return out.toWellFormed();
  });
}

const relations = (list) => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

// sheets: [{ name, widths, rows, table, charts }]. table: the first row is a header, kept in view and with filters.
// charts: as in chartXml, plus where they go: { row, column, width, height } in cells and pixels.
export async function workbook(sheets) {
  const names = sheetNames(sheets.map((s) => s.name));
  const files = [];
  const types = [['workbook.xml', 'spreadsheetml.sheet.main'], ['styles.xml', 'spreadsheetml.styles']];
  const filters = [];
  let drawings = 0;
  let charts = 0;
  sheets.forEach((sheet, i) => {
    const width = Math.max(1, ...sheet.rows.map((r) => r.length));
    const filtered = sheet.table && sheet.rows.length > 1;
    const area = `A1:${columnName(width - 1)}${sheet.rows.length}`;
    if (filtered) filters.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escape(`'${names[i].replace(/'/g, "''")}'!${area.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`)}</definedName>`);
    const data = sheet.rows.map((row, r) => `<row r="${r + 1}">${row.map((c, k) => cellXml(c, `${columnName(k)}${r + 1}`)).join('')}</row>`).join('');
    const path = `worksheets/sheet${i + 1}.xml`;
    types.push([path, 'spreadsheetml.worksheet']);
    files.push([`xl/${path}`, `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}">${sheet.table ? '' : '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'}<sheetViews><sheetView workbookViewId="0"${sheet.table ? '' : ' showGridLines="0"'}${i ? '' : ' tabSelected="1"'}>`
      + `${sheet.table ? '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>' : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
      + `<cols>${Array.from({ length: width }, (_, k) => `<col min="${k + 1}" max="${k + 1}" width="${sheet.widths?.[k] ?? 18}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData>`
      + `${filtered ? `<autoFilter ref="${area}"/>` : ''}${sheet.table ? '' : '<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>'}${sheet.charts?.length ? '<drawing r:id="rId1"/>' : ''}</worksheet>`]);
    if (!sheet.charts?.length) return;
    const drawing = `drawing${++drawings}.xml`;
    types.push([`drawings/${drawing}`, 'drawing']);
    files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, relations([['drawing', `/xl/drawings/${drawing}`]])]);
    files.push([`xl/drawings/${drawing}`, `${HEAD}<xdr:wsDr xmlns:xdr="${DRAWING}/spreadsheetDrawing" xmlns:a="${DRAWING}/main" xmlns:r="${OFFICE}">${sheet.charts.map(anchor).join('')}</xdr:wsDr>`]);
    files.push([`xl/drawings/_rels/${drawing}.rels`, relations(sheet.charts.map((chart) => {
      const target = `charts/chart${++charts}.xml`;
      types.push([target, 'drawingml.chart']);
      files.push([`xl/${target}`, chartXml(chart, names[i])]);
      return ['chart', `/xl/${target}`];
    }))]);
  });
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([path, type]) => `<Override PartName="/xl/${path}" ContentType="${MIME}.${type}+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', relations([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${escape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters.length ? `<definedNames>${filters.join('')}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', relations([...names.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']])],
    ['xl/styles.xml', STYLESHEET],
    ...files,
  ], `${MIME}.spreadsheetml.sheet`);
}
