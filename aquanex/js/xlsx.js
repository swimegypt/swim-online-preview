// AQUANEX — read an .xlsx in the browser, with nothing but the browser.
//
// An xlsx is a zip of XML. There is no library here on purpose: the app is
// offline-first, so it must not depend on a CDN to read a club's spreadsheet.
// DecompressionStream('deflate-raw') is native in every browser this app runs on.
//
// Xlsx.read(file) -> Promise<string[][]>  (rows of cells, as text)
// Xlsx.toCsv(rows) -> string              (what the import screen already understands)

window.Xlsx = (function () {
  function u16(dv, o) { return dv.getUint16(o, true); }
  function u32(dv, o) { return dv.getUint32(o, true); }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('xlsx_no_inflate');
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // the zip's central directory is at the end: read it, then each local entry
  async function unzip(buffer) {
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i -= 1) {
      if (u32(dv, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('xlsx_not_zip');

    const count = u16(dv, eocd + 10);
    let ptr = u32(dv, eocd + 16);
    const out = {};
    const dec = new TextDecoder('utf-8');

    for (let n = 0; n < count; n += 1) {
      if (u32(dv, ptr) !== 0x02014b50) break;
      const method = u16(dv, ptr + 10);
      const compSize = u32(dv, ptr + 20);
      const nameLen = u16(dv, ptr + 28);
      const extraLen = u16(dv, ptr + 30);
      const commentLen = u16(dv, ptr + 32);
      const localOff = u32(dv, ptr + 42);
      const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      // the local header repeats the name and lengths: data starts after them
      const lNameLen = u16(dv, localOff + 26);
      const lExtraLen = u16(dv, localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) out[name] = raw;
      else if (method === 8) out[name] = await inflateRaw(raw);
    }
    return out;
  }

  function decode(xml) { return xml ? new TextDecoder('utf-8').decode(xml) : ''; }

  function unescapeXml(s) {
    return String(s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
      .replace(/&amp;/g, '&');
  }

  function sharedStrings(xml) {
    if (!xml) return [];
    const out = [];
    const items = xml.match(/<si[\s>][\s\S]*?<\/si>|<si\/>/g) || [];
    items.forEach((si) => {
      const parts = si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || [];
      out.push(parts.map((t) => unescapeXml(t.replace(/<[^>]+>/g, ''))).join(''));
    });
    return out;
  }

  function colIndex(ref) {
    const letters = String(ref).replace(/[^A-Z]/gi, '').toUpperCase();
    let n = 0;
    for (let i = 0; i < letters.length; i += 1) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }

  function sheetRows(xml, shared) {
    const rows = [];
    const rowMatches = xml.match(/<row[\s>][\s\S]*?<\/row>/g) || [];
    rowMatches.forEach((rowXml) => {
      const cells = [];
      const cellMatches = rowXml.match(/<c[\s>][\s\S]*?<\/c>|<c[^>]*\/>/g) || [];
      cellMatches.forEach((c) => {
        const ref = (c.match(/r="([A-Z]+\d+)"/) || [])[1] || '';
        const type = (c.match(/t="([^"]+)"/) || [])[1] || '';
        let value = '';
        if (type === 's') {
          const v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          value = v === undefined ? '' : (shared[Number(v)] || '');
        } else if (type === 'inlineStr') {
          const t = (c.match(/<is>([\s\S]*?)<\/is>/) || [])[1] || '';
          value = unescapeXml((t.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
        } else {
          const v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          value = v === undefined ? '' : unescapeXml(v);
        }
        const idx = ref ? colIndex(ref) : cells.length;
        cells[idx] = value;
      });
      rows.push(cells.map((x) => (x === undefined ? '' : x)));
    });
    return rows;
  }

  function firstSheetPath(entries) {
    const names = Object.keys(entries).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
    names.sort((a, b) => Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]));
    return names[0];
  }

  async function read(file) {
    const entries = await unzip(await file.arrayBuffer());
    const shared = sharedStrings(decode(entries['xl/sharedStrings.xml']));
    const path = firstSheetPath(entries);
    if (!path) throw new Error('xlsx_no_sheet');
    return sheetRows(decode(entries[path]), shared);
  }

  // a date cell arrives as a serial number; the club writes dates as text, but
  // when Excel turned 2015-05-05 into 42129 we say it back as a date
  function serialToDate(n) {
    const days = Number(n);
    if (!Number.isFinite(days) || days < 20000 || days > 60000) return null;
    const ms = Math.round((days - 25569) * 86400 * 1000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 10);
  }

  function toCsv(rows) {
    const clean = (rows || []).filter((r) => r.some((c) => String(c || '').trim()));
    return clean.map((r) => r.map((cell) => {
      const s = String(cell === undefined || cell === null ? '' : cell);
      const asDate = /^\d{5}$/.test(s) ? serialToDate(s) : null;
      const v = asDate || s;
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(',')).join('\n');
  }

  return { read, toCsv };
})();
