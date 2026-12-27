// AQUANEX — SwimIQ: what a swimmer's times say.
//
// One screen over the rows the passport already holds. Nothing here invents a
// number: every figure comes from swim_marks, and every figure says where it
// came from and whether it can be trusted yet.
//
// Three rules the screen must not break:
//   1. A time with no recorder is treated as arriving from a watch: it is shown,
//      marked «محتاج مراجعة», and it never becomes the personal best.
//   2. Two times for the same swimmer, stroke, distance and day that differ by
//      less than a second are a duplicate: both stay, both are marked, neither
//      is deleted.
//   3. The pool length is not recorded yet (the club is still deciding 25/50),
//      so every time carries «طول الحمام غير محدد» and a comparison across
//      lengths is shown as mixed rather than quietly averaged.
const SwimIQ = (() => {
  const DAY = 24 * 60 * 60 * 1000;
  const STROKES = ['free', 'back', 'breast', 'fly', 'im'];

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // calendar months back, clamped to the last day of a short month, the way
  // postgres' `date - interval '6 months'` counts. 180 days would drift.
  const monthsBack = (from, n) => {
    const d = new Date(from.getFullYear(), from.getMonth(), 1);
    d.setMonth(d.getMonth() - n);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(from.getDate(), lastDay));
    return d;
  };
  const num = (v) => Number(v);

  // seconds → 1:35.20
  function clock(seconds) {
    const s = num(seconds);
    if (!Number.isFinite(s) || s <= 0) return '—';
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const sec = Math.floor(rest);
    const hundredths = Math.round((rest - sec) * 100);
    const secText = String(sec).padStart(2, '0');
    const hText = String(hundredths).padStart(2, '0');
    return m > 0 ? `${m}:${secText}.${hText}` : `${sec}.${hText}`;
  }

  // the source of a row, from what the row actually carries
  function sourceOf(mark) {
    if (mark.recorded_by) return 'manual';
    return 'watch';            // no person on the row: treat it as a device import
  }

  function enrich(marks) {
    const rows = (marks || []).map((m) => ({
      id: m.id,
      stroke: String(m.stroke || '').toLowerCase(),
      distance: num(m.distance_m),
      seconds: num(m.seconds),
      date: String(m.recorded_on || '').slice(0, 10),
      kind: m.kind || 'trial',
      meet: m.meet_name || null,
      source: sourceOf(m),
      // 25 or 50 when the person recording said so, null when they did not
      poolLength: (m.pool_length === 25 || m.pool_length === 50) ? Number(m.pool_length) : null,
      duplicate: false,
      needsReview: false,
    }));
    for (const r of rows) r.needsReview = r.source !== 'manual';

    // duplicates: same stroke, distance and day, less than a second apart
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        const a = rows[i];
        const b = rows[j];
        if (a.stroke !== b.stroke || a.distance !== b.distance || a.date !== b.date) continue;
        if (Math.abs(a.seconds - b.seconds) < 1) {
          a.duplicate = true;
          b.duplicate = true;
        }
      }
    }
    return rows;
  }

  function analyze(marks, opts = {}) {
    const today = opts.today ? new Date(opts.today) : new Date();
    const rows = enrich(marks);
    const stroke = opts.stroke || 'all';
    const distance = opts.distance ? num(opts.distance) : 0;

    const filtered = rows.filter((r) => (stroke === 'all' || r.stroke === stroke)
      && (!distance || r.distance === distance));

    // the personal best is the fastest time a person entered
    const trusted = filtered.filter((r) => !r.needsReview);
    const best = trusted.length
      ? trusted.reduce((acc, r) => (r.seconds < acc.seconds ? r : acc), trusted[0])
      : null;

    // compare YYYY-MM-DD strings: no time of day, no timezone, so the boundary
    // day counts and the day before it does not
    const cut = iso(monthsBack(today, 6));
    const cut2 = iso(monthsBack(today, 12));
    const inLast = filtered.filter((r) => r.date >= cut);
    const inPrev = filtered.filter((r) => r.date >= cut2 && r.date < cut);

    // per stroke, distance and pool length: a 100 m swim in a 25 m pool is not
    // the same swim as one in a 50 m pool, and a time with no stated length is
    // never folded into either
    const lengthKey = (r) => (r.poolLength === null ? 'unknown' : String(r.poolLength));
    const keys = [...new Set(filtered.map((r) => `${r.stroke}|${r.distance}|${lengthKey(r)}`))].sort();
    const comparison = keys.map((k) => {
      const [st, dist, len] = k.split('|');
      const pick = (list) => list.filter((r) => r.stroke === st && String(r.distance) === dist
        && lengthKey(r) === len && !r.needsReview);
      const now = pick(inLast);
      const before = pick(inPrev);
      const bestNow = now.length ? Math.min(...now.map((r) => r.seconds)) : null;
      const bestBefore = before.length ? Math.min(...before.map((r) => r.seconds)) : null;
      return {
        stroke: st,
        distance: num(dist),
        last6: bestNow,
        prev6: bestBefore,
        delta: bestNow !== null && bestBefore !== null ? bestNow - bestBefore : null,
        poolLength: len === 'unknown' ? null : Number(len),
        mixed: len === 'unknown',          // a row with no stated length is not a like-for-like comparison
      };
    }).filter((c) => c.last6 !== null || c.prev6 !== null);

    const series = filtered
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({ date: r.date, seconds: r.seconds, stroke: r.stroke, distance: r.distance, needsReview: r.needsReview }));

    return {
      rows: filtered,
      best,
      count: filtered.length,
      last6Count: inLast.length,
      prev6Count: inPrev.length,
      last6TotalSeconds: inLast.reduce((s, r) => s + r.seconds, 0),
      reviewCount: filtered.filter((r) => r.needsReview).length,
      duplicateCount: filtered.filter((r) => r.duplicate).length,
      comparison,
      series,
      strokes: [...new Set(rows.map((r) => r.stroke))].filter(Boolean),
      distances: [...new Set(rows.map((r) => r.distance))].filter(Boolean).sort((a, b) => a - b),
      poolLengthKnown: rows.some((r) => r.poolLength !== null),
    };
  }

  // ---- the screen ----------------------------------------------------------
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // every word on this screen lives in i18n/<locale>.json under "swimiq";
  // the Arabic here is the fallback for a render before i18n has loaded
  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`swimiq.${key}`);
        if (typeof v === 'string' && v !== `swimiq.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n on this page: keep the Arabic */ }
    return fallback;
  };

  const words = () => ({
    stroke: {
      free: t('stroke.free', 'حرة'), back: t('stroke.back', 'ظهر'),
      breast: t('stroke.breast', 'صدر'), fly: t('stroke.fly', 'فراشة'),
      im: t('stroke.im', 'متنوعة'),
    },
    all: t('all', 'كل الأنواع'), anyDistance: t('anyDistance', 'كل المسافات'),
    title: t('title', 'SwimIQ — تحليل الأداء'),
    subtitle: t('subtitle', 'أحسن الأزمنة وتطورها، من الأزمنة المسجلة في الجواز'),
    pb: t('pb', 'أحسن زمن'), last6: t('last6', 'عدد الأزمنة في آخر ٦ شهور'),
    review: t('review', 'أزمنة محتاجة مراجعة'),
    poolUnknown: t('poolUnknown', 'طول الحمام غير محدد'),
    watch: t('watch', 'من ساعة'), manual: t('manual', 'يدوي'), m: t('m', 'م'),
    needsReview: t('needsReview', 'محتاج مراجعة'),
    duplicate: t('duplicate', 'مكرر — للمراجعة'),
    duplicateCount: t('duplicateCount', 'زمن مكرر'),
    mixed: t('mixed', 'مقارنة مختلطة'),
    progress: t('progress', 'تطور الزمن'), pbLine: t('pbLine', 'أحسن زمن'),
    vs: t('vs', 'آخر ٦ شهور مقابل الـ٦ اللي قبلها'),
    bestTable: t('bestTable', 'أحسن الأزمنة ومصدرها'),
    none: t('none', 'مفيش أزمنة مسجلة للسبّاح ده لسه'),
    filterStroke: t('filterStroke', 'النوع'), filterDistance: t('filterDistance', 'المسافة'),
    better: t('better', 'أسرع'), slower: t('slower', 'أبطأ'), same: t('same', 'زي ما هو'),
    noData: t('noData', 'مفيش بيانات للمقارنة'),
    time: t('time', 'الزمن'), date: t('date', 'التاريخ'), source: t('source', 'المصدر'),
    last6col: t('last6col', 'آخر ٦ شهور'), prev6col: t('prev6col', 'الـ٦ اللي قبلها'),
    delta: t('delta', 'الفرق'), sec: t('sec', 'ث'),
    inBook: t('inBook', 'زمن في السجل'), passport: t('passport', 'الجواز'),
  });

  function chip(kind, text) {
    return `<span class="iq-chip iq-chip-${kind}">${esc(text)}</span>`;
  }

  function card(title, value, note) {
    return `<div class="card card-pad iq-card">
      <div class="iq-card-title">${esc(title)}</div>
      <div class="iq-card-value num">${esc(value)}</div>
      ${note ? `<div class="iq-card-note">${esc(note)}</div>` : ''}
    </div>`;
  }

  // the line: a real time axis left to right, the faster time higher up, the
  // personal best drawn where it belongs
  function chart(series, pb, label) {
    if (series.length < 2) {
      return `<div class="empty"><p class="muted">${esc(label.noData)}</p></div>`;
    }
    const w = 640;
    const h = 210;
    const padL = 56;
    const padR = 18;
    const padT = 16;
    const padB = 30;
    const when = (d) => new Date(`${d}T00:00:00`).getTime();
    const t0 = Math.min(...series.map((p) => when(p.date)));
    const t1 = Math.max(...series.map((p) => when(p.date)));
    const span = (t1 - t0) || 1;
    const values = series.map((p) => p.seconds).concat(pb === null || pb === undefined ? [] : [pb]);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const room = (hi - lo) || 1;
    const top = lo - room * 0.14;
    const bottom = hi + room * 0.14;
    const x = (d) => padL + ((when(d) - t0) / span) * (w - padL - padR);
    const y = (v) => padT + ((v - top) / (bottom - top)) * (h - padT - padB);
    const path = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)},${y(p.seconds).toFixed(1)}`).join(' ');
    const dots = series.map((p) => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.seconds).toFixed(1)}" r="${p.needsReview ? 4 : 3}"
      class="${p.needsReview ? 'iq-dot-review' : 'iq-dot'}"><title>${esc(`${p.date} · ${clock(p.seconds)}`)}</title></circle>`).join('');
    const ticks = [top, (top + bottom) / 2, bottom].map((v) => `
        <line x1="${padL}" y1="${y(v).toFixed(1)}" x2="${w - padR}" y2="${y(v).toFixed(1)}" class="iq-grid" />
        <text x="${padL - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="iq-axis-text">${esc(clock(Math.round(v * 100) / 100))}</text>`).join('');
    const pbLine = pb === null || pb === undefined ? '' : `
        <line x1="${padL}" y1="${y(pb).toFixed(1)}" x2="${w - padR}" y2="${y(pb).toFixed(1)}" class="iq-pb" />
        <text x="${w - padR}" y="${(y(pb) - 6).toFixed(1)}" text-anchor="end" class="iq-pb-text">${esc(label.pbLine)} ${esc(clock(pb))}</text>`;
    return `<svg class="iq-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label.progress)}" style="direction:ltr">
      ${ticks}
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" class="iq-axis" />
      ${pbLine}
      <path d="${path}" class="iq-line" />
      ${dots}
      <text x="${padL}" y="${h - 8}" text-anchor="start" class="iq-axis-text">${esc(series[0].date)}</text>
      <text x="${w - padR}" y="${h - 8}" text-anchor="end" class="iq-axis-text">${esc(series[series.length - 1].date)}</text>
    </svg>`;
  }

  function render(data, ctx = {}) {
    const label = words();
    const a = ctx.analysis || analyze(data.marks, ctx.opts || {});
    const swimmer = data.swimmer || {};
    const stroke = (ctx.opts && ctx.opts.stroke) || 'all';
    const distance = (ctx.opts && ctx.opts.distance) || '';
    const swimmerId = swimmer.id || '';
    const q = (extra) => {
      const parts = [];
      if (stroke !== 'all') parts.push(`stroke=${stroke}`);
      if (distance) parts.push(`distance=${distance}`);
      const s = parts.join('&');
      return `#/swimiq/${swimmerId}${s ? `?${s}` : ''}${extra || ''}`;
    };

    const rows = a.rows.slice().sort((x, y) => x.seconds - y.seconds);
    const table = rows.length ? `<div class="iq-scroll"><table class="iq-table">
      <thead><tr>
        <th>${esc(label.filterStroke)}</th><th>${esc(label.filterDistance)}</th>
        <th>${esc(label.time)}</th><th>${esc(label.date)}</th><th>${esc(label.source)}</th><th></th>
      </tr></thead>
      <tbody>${rows.map((r) => `<tr class="${r.needsReview ? 'iq-row-review' : ''}">
        <td>${esc(label.stroke[r.stroke] || r.stroke)}</td>
        <td class="num">${esc(r.distance)} ${esc(label.m)}</td>
        <td class="num"><b>${esc(clock(r.seconds))}</b></td>
        <td class="num">${esc(r.date)}</td>
        <td>${chip(r.source === 'manual' ? 'manual' : 'watch', r.source === 'manual' ? label.manual : label.watch)}</td>
        <td class="iq-flags">
          ${r.poolLength === null ? chip('pool', label.poolUnknown) : chip('poolok', `${r.poolLength} ${label.m}`)}
          ${r.needsReview ? chip('review', label.needsReview) : ''}
          ${r.duplicate ? chip('dup', label.duplicate) : ''}
        </td>
      </tr>`).join('')}</tbody></table></div>`
      : `<div class="empty"><p class="muted">${esc(label.none)}</p></div>`;

    const vs = a.comparison.length ? `<div class="iq-scroll"><table class="iq-table">
      <thead><tr><th>${esc(label.filterStroke)}</th><th>${esc(label.filterDistance)}</th>
        <th>${esc(label.last6col)}</th><th>${esc(label.prev6col)}</th><th>${esc(label.delta)}</th><th></th></tr></thead>
      <tbody>${a.comparison.map((c) => {
    const delta = c.delta === null ? null : c.delta;
    const word = delta === null ? label.noData : (delta < 0 ? label.better : (delta > 0 ? label.slower : label.same));
    return `<tr>
        <td>${esc(label.stroke[c.stroke] || c.stroke)}</td>
        <td class="num">${esc(c.distance)} ${esc(label.m)}</td>
        <td class="num">${c.last6 === null ? '—' : esc(clock(c.last6))}</td>
        <td class="num">${c.prev6 === null ? '—' : esc(clock(c.prev6))}</td>
        <td class="num">${delta === null ? '—' : `${delta < 0 ? '−' : '+'}${esc(Math.abs(delta).toFixed(2))} ${esc(label.sec)} · ${esc(word)}`}</td>
        <td>${c.mixed ? chip('mixed', label.mixed) : chip('poolok', `${c.poolLength} ${label.m}`)}</td>
      </tr>`;
  }).join('')}</tbody></table></div>`
      : `<div class="empty"><p class="muted">${esc(label.noData)}</p></div>`;

    return `<style>
      .iq { display: grid; gap: 14px; }
      .iq-filters { display: flex; gap: 10px; flex-wrap: wrap; }
      .iq-filters .field { min-width: 150px; }
      .iq-cards { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
      .iq-card-title { font-size: 12px; color: var(--muted, #9fb6c9); }
      .iq-card-value { font-size: 26px; font-weight: 800; line-height: 1.2; }
      .iq-card-note { font-size: 12px; color: var(--muted, #9fb6c9); }
      .iq-chart { width: 100%; height: auto; }
      .iq-line { fill: none; stroke: var(--accent, #38e0ff); stroke-width: 2.5; }
      .iq-dot { fill: var(--accent, #38e0ff); }
      .iq-dot-review { fill: #ffb020; }
      .iq-axis { stroke: rgba(159, 182, 201, .35); stroke-width: 1; }
      .iq-axis-text { fill: var(--muted, #9fb6c9); font-size: 11px; }
      .iq-grid { stroke: rgba(159, 182, 201, .12); stroke-width: 1; }
      .iq-pb { stroke: rgba(56, 224, 255, .55); stroke-width: 1.5; stroke-dasharray: 6 4; }
      .iq-pb-text { fill: #8fd8ea; font-size: 10px; }
      .iq-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
      .iq-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .iq-table th, .iq-table td { padding: 7px 6px; border-bottom: 1px solid rgba(159, 182, 201, .18); text-align: start; }
      .iq-row-review { background: rgba(255, 176, 32, .07); }
      .iq-flags { display: flex; gap: 4px; flex-wrap: wrap; }
      .iq-chip { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; white-space: nowrap; }
      .iq-chip-pool { background: rgba(159, 182, 201, .16); color: var(--muted, #9fb6c9); }
      .iq-chip-poolok { background: rgba(56, 224, 255, .10); color: #8fd8ea; }
      .iq-chip-manual { background: rgba(56, 224, 255, .14); color: #38e0ff; }
      .iq-chip-watch { background: rgba(255, 176, 32, .16); color: #ffb020; }
      .iq-chip-review { background: rgba(255, 176, 32, .16); color: #ffb020; }
      .iq-chip-dup { background: rgba(255, 96, 96, .16); color: #ff7b7b; }
      .iq-chip-mixed { background: rgba(159, 182, 201, .16); color: var(--muted, #9fb6c9); }
    </style>
    <div class="iq">
      <div class="between wrap">
        <div class="section-title">
          <h1>${esc(label.title)}</h1>
          <span class="muted">${esc(swimmer.full_name || '')} · ${esc(label.subtitle)}</span>
        </div>
        <div class="row wrap">
          <a class="btn" href="#/passport/${esc(swimmerId)}">${esc(label.passport)}</a>
        </div>
      </div>

      <div class="iq-filters">
        <label class="field"><span>${esc(label.filterStroke)}</span>
          <select class="select" data-iq="stroke">
            <option value="all" ${stroke === 'all' ? 'selected' : ''}>${esc(label.all)}</option>
            ${a.strokes.map((s) => `<option value="${esc(s)}" ${stroke === s ? 'selected' : ''}>${esc(label.stroke[s] || s)}</option>`).join('')}
          </select></label>
        <label class="field"><span>${esc(label.filterDistance)}</span>
          <select class="select" data-iq="distance">
            <option value="">${esc(label.anyDistance)}</option>
            ${a.distances.map((d) => `<option value="${esc(d)}" ${String(distance) === String(d) ? 'selected' : ''}>${esc(d)} ${esc(label.m)}</option>`).join('')}
          </select></label>
      </div>

      <div class="iq-cards">
        ${card(label.pb, a.best ? clock(a.best.seconds) : '—', a.best ? `${label.stroke[a.best.stroke] || a.best.stroke} · ${a.best.distance} ${label.m} · ${a.best.date}` : '')}
        ${card(label.last6, String(a.last6Count), `${label.anyDistance} · ${a.count} ${label.inBook}`)}
        ${card(label.review, String(a.reviewCount), a.duplicateCount ? `${a.duplicateCount} ${label.duplicateCount}` : '')}
      </div>

      <div class="card card-pad">
        <h3>${esc(label.progress)}</h3>
        ${chart(a.series, a.best ? a.best.seconds : null, label)}
      </div>

      <div class="card card-pad">
        <h3>${esc(label.vs)}</h3>
        ${vs}
      </div>

      <div class="card card-pad">
        <h3>${esc(label.bestTable)}</h3>
        ${table}
      </div>
    </div>`;
  }

  return { analyze, render, clock, enrich, sourceOf };
})();

if (typeof window !== 'undefined') window.SwimIQ = SwimIQ;
if (typeof module !== 'undefined' && module.exports) module.exports = SwimIQ;
