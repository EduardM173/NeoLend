import { crc32, deflateSync } from 'node:zlib';
import { demoIdentities, demoPortraits } from '../../shared/fixtures.mjs';

export const documentTypes = { txt: 'text/plain', pdf: 'application/pdf', png: 'image/png' };

function pngChunk(type, bytes) {
  const chunk = Buffer.alloc(bytes.length + 12);
  chunk.writeUInt32BE(bytes.length);
  chunk.write(type, 4);
  bytes.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function demoPng(id) {
  const size = 32;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  const pixels = Buffer.from(demoPortraits[id], 'hex');
  const rows = Buffer.alloc(size * (size + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rows[y * (size + 1) + x + 1] = pixels[Math.floor(y / 8) * 4 + Math.floor(x / 8)];
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header),
    pngChunk('tEXt', Buffer.from('Documento\0NeoLend demo BO - ' + id)),
    pngChunk('IDAT', deflateSync(rows, { level: 0 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function demoPdf(id) {
  const name = demoIdentities[id].normalize('NFD').replace(/\p{Mark}/gu, '');
  const content = [
    'BT /F1 20 Tf 28 155 Td (NeoLend - Documento academico) Tj',
    '0 -32 Td /F1 14 Tf (' + name + ') Tj',
    '0 -24 Td (Bolivia - ' + id + ') Tj',
    '0 -24 Td (Retrato: ' + demoPortraits[id] + ') Tj ET',
    ''
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(content) + ' >>\nstream\n' + content + 'endstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  return Buffer.from(pdf + 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + Buffer.byteLength(pdf) + '\n%%EOF\n');
}

const demoFiles = new Map(Object.keys(demoIdentities).map(id => [id, {
  txt: Buffer.from('NEOLEND DEMO BO\n' + id + '\nRETRATO ' + demoPortraits[id] + '\n'),
  pdf: demoPdf(id),
  png: demoPng(id)
}]));

export function demoDocument(id, format) {
  return demoFiles.get(id)?.[format];
}

export function identifyDocument(document, format) {
  if (typeof document !== 'string' || !document.length) return;
  if (format === 'pdf' || format === 'png') {
    if (document.length > 5464) return;
    for (const [id, files] of demoFiles) {
      if (files[format].toString('base64') === document) return { fixture: id, portrait: demoPortraits[id] };
    }
    return;
  }
  if ((format !== undefined && format !== 'txt') || Buffer.byteLength(document) > 4096) return;
  const parsed = /^NEOLEND DEMO BO\r?\n([A-Z0-9-]+)(?:\r?\nRETRATO ([0-9a-f]{32}))?\r?\n?$/.exec(document);
  if (parsed && demoFiles.has(parsed[1])) {
    return { fixture: parsed[1], portrait: parsed[2] ?? demoPortraits[parsed[1]] };
  }
}
