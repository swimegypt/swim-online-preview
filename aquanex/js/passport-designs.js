// AQUANEX — three ways to read a swimmer's passport. Same rows, three structures:
// a card you carry, a dossier you file, a certificate you hang. Nothing here invents a
// number: every figure comes from the payload the passport already loads.
const ViewsDesigns = (() => {
  const t = I18n.t;
  const esc = UI.esc;
  const STROKES = ['free', 'back', 'breast', 'fly'];

  function clock(seconds) {
    const s = Number(seconds);
    if (!s || Number.isNaN(s)) return '—';
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const whole = Math.floor(rest);
    const h = Math.round((rest - whole) * 100);
    return m > 0 ? `${m}:${String(whole).padStart(2, '0')}.${String(h).padStart(2, '0')}` : `${whole}.${String(h).padStart(2, '0')}`;
  }

  function best(marks, stroke, distance) {
    const pool = marks.filter((m) => m.stroke === stroke && Number(m.distance_m) === distance);
    if (!pool.length) return null;
    return pool.reduce((a, b) => (Number(b.seconds) < Number(a.seconds) ? b : a));
  }

  function stars(n) {
    const full = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    return `<span class="stars">${[0, 1, 2, 3, 4].map((i) => `<span class="star ${i < full ? 'on' : ''}">★</span>`).join('')}</span>`;
  }

  // the package name in the page's language, when the club gave one
  function pkgName(d, sub) {
    const raw = ((sub || {}).packages || {}).name || '';
    if (I18n.locale() !== 'en') return raw;
    const row = (d.packages || []).find((p) => p.id === sub.package_id) || {};
    return row.name_en || raw;
  }

  function facts(d) {
    const sw = d.swimmer;
    const sub = (sw.subscriptions || []).find((x) => x.status === 'active') || (sw.subscriptions || [])[0] || null;
    const present = (d.attendance || []).filter((a) => a.status === 'present').length;
    const all = (d.attendance || []).length;
    const rate = all ? Math.round((present / all) * 100) : 0;
    const b100 = best(d.marks || [], 'free', 100);
    const group = (sw.groups || [])[0] || null;
    const slotMinutes = group && group.slots && group.slots.length
      ? group.slots.reduce((sum, s) => {
        const [h1, m1] = String(s.starts_at).split(':').map(Number);
        const [h2, m2] = String(s.ends_at).split(':').map(Number);
        return sum + Math.max(0, (h2 * 60 + m2) - (h1 * 60 + m1));
      }, 0) / group.slots.length : 0;
    const distance = slotMinutes ? Math.round((present * slotMinutes) / 10) * 10 : null;
    const latest = {};
    // newest first: the payload does not promise an order, and the lane must show the last word
    (d.skills || []).slice().sort((a, b) => String(b.assessed_on || '').localeCompare(String(a.assessed_on || '')))
      .forEach((r) => { if (!latest[r.skill]) latest[r.skill] = r; });
    return {
      sw, sub, present, all, rate, b100, group, distance, latest,
      left: sub ? Number(sub.sessions_total) - Number(sub.sessions_used) : null,
      pays: d.payments || [],
      paid: (d.payments || []).reduce((n, p) => n + Number(p.amount || 0), 0),
      guardians: sw.guardians || [],
    };
  }

  const head = (d, active) => {
    const tabs = [['merged', t('pp.merged')], ['card', t('pp.card')], ['dossier', t('pp.dossier')], ['certificate', t('pp.cert')]];
    // rating a skill is the coach's quick note on a swimmer: the passport redesign dropped the
    // button the old view had. Same permission the rest of the swimmer screens use.
    // the office always; a coach when they take attendance, which is the deck permission
    const canRate = typeof API !== 'undefined' && (API.canManage() || API.can('attendance'));
    return `
      <div class="between wrap pp-head no-print">
        <div class="row">
          <button class="btn btn-icon btn-ghost" data-action="back-swimmers">←</button>
          <div class="section-title"><h1>${esc(t('passport.title'))}</h1><span class="muted">${esc(d.swimmer.full_name)}</span></div>
        </div>
        <div class="row">
          <div class="seg pp-switch">
            ${tabs.map(([id, label]) => `<button class="seg-btn ${active === id ? 'on' : ''}" data-action="pp-design" data-design="${id}">${esc(label)}</button>`).join('')}
          </div>
          ${canRate ? `<button class="btn" data-action="record-mark" data-id="${esc(d.swimmer.id)}">+ ${esc(t('passport.recordMark'))}</button>` : ''}
          ${canRate ? `<a class="btn" href="#/swimiq/${esc(d.swimmer.id)}">${esc(t('swimiq.open'))}</a>` : ''}
          ${canRate ? `<a class="btn btn-ghost" href="#/quest/${esc(d.swimmer.id)}">${esc(t('quest.open'))}</a>` : ''}
          ${canRate ? `<button class="btn" data-action="rate-skill" data-id="${esc(d.swimmer.id)}">${esc(t('passport.rateSkill'))}</button>` : ''}
          <button class="btn" data-action="pp-share" data-id="${esc(d.swimmer.id)}">${esc(t('pp.share'))}</button>
          <button class="btn btn-primary" data-action="print-passport">${esc(t('passport.print'))}</button>
        </div>
      </div>`;
  };

  // d comes in as an argument: the helper sits outside card/certificate, so it cannot see their payload
  // the certificate spells the package out: a bare «6 من 12» next to a lifetime total reads as a contradiction
  const subLine = (f, d, verbose = false) => (f.sub
    ? `<div class="pp-subrow">
        <span class="pp-subname">${esc(pkgName(d, f.sub) || t('swimmers.subscription'))}</span>
        <span class="pp-badge pp-badge-${esc(f.sub.status)}">${esc(t('sub.' + f.sub.status))}</span>
        <span class="pp-num">${verbose
          ? t('pp.subLeft', { n: `<bdi dir="ltr" class="pp-num">${UI.num(f.left)}</bdi>`, total: `<bdi dir="ltr" class="pp-num">${UI.num(f.sub.sessions_total)}</bdi>` })
          : `${UI.num(f.left)} ${esc(t('common.ofN'))} ${UI.num(f.sub.sessions_total)}`}</span>
        ${f.sub.ends_on ? `<span class="small muted">${esc(t('pp.endsOn'))} <span class="pp-num">${esc(UI.date(f.sub.ends_on))}</span></span>` : ''}
      </div>`
    : `<div class="small muted">${esc(t('swimmers.noSub'))}</div>`);

  const guardianList = (f) => (f.guardians.length
    ? `<div class="pp-chips">${f.guardians.map((g) => `<span class="pp-chip">${esc(g.full_name)}<b>${esc(t('relations.' + (g.relation || 'guardian')) || g.relation || '')}</b></span>`).join('')}</div>`
    : `<div class="small muted">${esc(t('swimmers.noGuardian'))}</div>`);

  const payBlock = (f, big, labelled = true) => `<div class="pp-pays${big ? ' pp-pays-big' : ''}">
      <div>${labelled ? `<div class="pp-paylabel">${esc(t('pp.payments'))}</div>` : ''}
        <div class="pp-paynum pp-num">${esc(UI.money(f.paid))} <span class="small muted">${esc(t('common.egp'))}</span></div></div>
      <div class="small muted">${esc(UI.count(f.pays.length, 'payments'))}</div>
      <button class="btn btn-sm" data-action="pp-mypayments">${esc(t('pp.openPayments'))}</button>
    </div>`;

  const skillBars = (f) => STROKES.map((s) => {
    const r = f.latest[s];
    const v = r ? Math.max(0, Math.min(5, Number(r.stars) || 0)) : 0;
    return `<div class="pp-skill">
      <div class="between"><span>${esc(t('passport.stroke.' + s))}</span><span class="small muted num">${r ? `${UI.num(v)}/5` : esc(t('passport.notAssessed'))}</span></div>
      <div class="pp-bar"><i style="width:${v * 20}%"></i></div>
    </div>`;
  }).join('');

  // the last five things that actually happened: first session, milestones, and the days a
  // best time was set. Nothing invented, and nothing shown twice.
  function events(d) {
    const out = [];
    const myAtt = (d.attendance || []).filter((a) => a.status === 'present')
      .slice().sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)));
    if (myAtt.length) out.push({ at: myAtt[0].session_date, text: t('passport.tlFirst') });
    [10, 25, 50, 100].forEach((n) => {
      if (myAtt.length >= n) out.push({ at: (d.nthDate || {})[n] || null, text: UI.count(n, 'sessions') });
    });
    const bests = {};
    (d.marks || []).forEach((m) => {
      const key = `${m.stroke}-${m.distance_m}`;
      if (!bests[key] || Number(m.seconds) < Number(bests[key].seconds)) bests[key] = m;
    });
    Object.values(bests).slice(0, 4).forEach((m) => out.push({
      at: m.recorded_on,
      text: `${t('passport.stroke.' + m.stroke)} ${UI.num(m.distance_m)}${t('passport.m')} · ${clock(m.seconds)}`,
    }));
    return out.filter((e) => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
  }

  // the coach's last word on this swimmer. skill_ratings carries a note column; when the club
  // writes one it is shown as written, and when it does not the page says these are numbers.
  function lastAssess(d, f) {
    const rows = (d.skills || []).slice().sort((a, b) => String(b.assessed_on || '').localeCompare(String(a.assessed_on || '')));
    if (!rows.length) return `<span class="small muted">${esc(t('passport.notAssessed'))}</span>`;
    const day = rows[0].assessed_on;
    const sameDay = rows.filter((r) => r.assessed_on === day);
    const note = sameDay.map((r) => (r.note || '').trim()).filter(Boolean)[0];
    // the numbers are the lanes right below this line: the line carries the date and, when the
    // club wrote one, the coach's own sentence
    return `<span class="pp-num small">${esc(day ? UI.date(day) : '')}</span>
      ${note ? `<span class="small pp-m-note">${esc(note)}</span>` : `<span class="small muted">${esc(t('pp.numbersOnly'))}</span>`}`;
  }

  // every milestone the certificate shows, with whether it has been reached yet
  function allMilestones(d) {
    const myAtt = (d.attendance || []).filter((a) => a.status === 'present')
      .slice().sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)));
    return [10, 25, 50, 100].map((n) => ({ n, done: myAtt.length >= n, at: myAtt.length >= n ? ((d.nthDate || {})[n] || null) : null }));
  }

  const milestones = (d, f) => {
    const out = [];
    const myAtt = (d.attendance || []).filter((a) => a.status === 'present')
      .slice().sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)));
    [10, 25, 50, 100].forEach((n) => {
      if (myAtt.length >= n) out.push({ n, at: d.nthDate && d.nthDate[n] ? d.nthDate[n] : null });
    });
    return out;
  };

  // a lane per stroke, drawn from the real best times: no chart library, no invented points
  function laneTrack(d) {
    const marks = d.marks || [];
    const rows = STROKES.map((st) => {
      const pool = marks.filter((m) => m.stroke === st);
      if (!pool.length) return null;
      const b = pool.reduce((a, x) => (Number(x.seconds) < Number(a.seconds) ? x : a));
      return { st, seconds: Number(b.seconds), dist: Number(b.distance_m) || 0 };
    }).filter(Boolean);
    if (!rows.length) return `<div class="small muted">${esc(t('passport.noChartHint'))}</div>`;
    const max = Math.max(...rows.map((r) => r.seconds));
    return rows.map((r) => `<div class="pp-c-lane"><span>${esc(t('passport.stroke.' + r.st))} ${UI.num(r.dist)}${esc(t('passport.m'))}</span>
        <div class="pp-c-rail"><i style="width:${Math.max(8, Math.round((max / r.seconds) * 100))}%"></i></div>
        <b class="pp-num">${esc(clock(r.seconds))}</b></div>`).join('');
  }

  // ---------------------------------------------------------------- A. the card you carry
  function card(d) {
    const f = facts(d);
    return `${head(d, 'card')}
      <div class="pp-a">
        <section class="pp-a-pass">
          <div class="pp-a-top">
            <div class="pp-a-monogram">${esc(UI.initials(f.sw.full_name))}</div>
            <div class="pp-a-id">
              <div class="pp-a-club">${esc(d.orgName || 'AQUANEX')}</div>
              <h2>${esc(f.sw.full_name)}</h2>
              <div class="pp-a-meta">${esc(f.group ? f.group.name : '—')}${f.sw.level ? ` · ${esc(f.sw.level)}` : ''}</div>
            </div>
            <div class="pp-a-seal" aria-hidden="true"><span>${esc((d.orgName || 'AQUANEX').slice(0, 2).toUpperCase())}</span></div>
          </div>
          <div class="pp-a-strip">
            <div><b>${esc(t('passport.age'))}</b><span class="pp-num">${UI.num(UI.age(f.sw.birth_date))}</span></div>
            <div><b>${esc(t('passport.coach'))}</b><span>${esc(d.coachName || '—')}</span></div>
            <div><b>${esc(t('passport.joined'))}</b><span class="pp-num">${esc(d.joinedOn ? UI.date(d.joinedOn) : '—')}</span></div>
            <div><b>${esc(t('passport.sessions'))}</b><span class="pp-num">${UI.num(f.present)}</span></div>
          </div>
          <div class="pp-a-best">
            <div class="pp-a-bestlabel">${esc(t('passport.best100'))}</div>
            <div class="pp-a-bestnum pp-num">${esc(f.b100 ? clock(f.b100.seconds) : '—')}</div>
            <div class="small">${esc(f.b100 ? UI.date(f.b100.recorded_on) : t('passport.noMark'))}</div>
          </div>
        </section>

        <section class="pp-a-side pp-a-three">
          <div class="pp-a-panel">
            <h3>${esc(t('pp.subscription'))}</h3>
            ${subLine(f, d)}
          </div>
          <div class="pp-a-panel">
            <h3>${esc(t('pp.guardians'))}</h3>
            ${guardianList(f)}
          </div>
          <div class="pp-a-panel">
            <h3>${esc(t('pp.attendance'))}</h3>
            <div class="pp-a-rate"><span class="pp-num">${UI.num(f.rate)}%</span>
              <span class="small muted">${esc(UI.count(f.present, 'sessions'))}${f.distance === null ? '' : ` · ${esc(UI.count(f.distance, 'minutes'))} ${esc(t('passport.waterTime'))}`}</span></div>
          </div>
        </section>

        <section class="pp-a-panel pp-a-wide">
          <h3>${esc(t('passport.skills'))}</h3>
          <div class="pp-a-skills">${skillBars(f)}</div>
        </section>

        <section class="pp-a-panel pp-a-half">
          <h3>${esc(t('passport.timeline'))}</h3>
          <div class="pp-a-miles">
            ${events(d).map((e) => `<div class="pp-mile"><em class="pp-num">${esc(UI.date(e.at))}</em><span>${esc(e.text)}</span></div>`).join('') || `<div class="small muted">${esc(t('passport.noTimeline'))}</div>`}
          </div>
        </section>

        <section class="pp-a-panel pp-a-wide">
          <h3>${esc(t('passport.chartTitle'))}</h3>
          <div class="pp-b-track">${laneTrack(d)}</div>
        </section>

        <section class="pp-a-panel pp-a-half">
          <h3>${esc(t('pp.payments'))}</h3>
          ${payBlock(f, false, false)}
        </section>
      </div>`;
  }

  // ---------------------------------------------------------------- B. the dossier you file
  function dossier(d) {
    const f = facts(d);
    const rows = [
      [t('passport.age'), `<span class="pp-num">${UI.num(UI.age(f.sw.birth_date))}</span>`],
      [t('swimmers.group'), esc(f.group ? f.group.name : '—')],
      [t('swimmers.level'), esc(f.sw.level || '—')],
      [t('passport.coach'), esc(d.coachName || '—')],
      [t('passport.joined'), `<span class="pp-num">${esc(d.joinedOn ? UI.date(d.joinedOn) : '—')}</span>`],
    ];
    return `${head(d, 'dossier')}
      <div class="pp-b">
        <aside class="pp-b-rail">
          <div class="pp-b-id">
            <div class="pp-a-monogram">${esc(UI.initials(f.sw.full_name))}</div>
            <h2>${esc(f.sw.full_name)}</h2>
            <div class="small muted">${esc(d.orgName || 'AQUANEX')}</div>
          </div>
          <table class="pp-b-table no-print">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>
          <h3 class="pp-b-h">${esc(t('pp.subscription'))}</h3>
          ${f.sub ? `<table class="pp-b-table no-print">
            <tr><th>${esc(t('packages.title'))}</th><td>${esc(pkgName(d, f.sub) || '—')}</td></tr>
            <tr><th>${esc(t('common.status'))}</th><td><span class="pp-badge pp-badge-${esc(f.sub.status)}">${esc(t('sub.' + f.sub.status))}</span></td></tr>
            <tr><th>${esc(t('swimmers.remaining'))}</th><td class="pp-num">${UI.ratio(f.left, f.sub.sessions_total)}</td></tr>
            <tr><th>${esc(t('pp.endsOn'))}</th><td class="pp-num">${esc(f.sub.ends_on ? UI.date(f.sub.ends_on) : '—')}</td></tr>
          </table>` : `<div class="small muted">${esc(t('swimmers.noSub'))}</div>`}
          <h3 class="pp-b-h">${esc(t('pp.guardians'))}</h3>
          <table class="pp-b-table no-print">${f.guardians.map((g) => `<tr><th>${esc(g.full_name)}</th><td class="small muted">${esc(t('relations.' + (g.relation || 'guardian')) || '')}</td></tr>`).join('') || `<tr><td class="small muted">${esc(t('swimmers.noGuardian'))}</td></tr>`}</table>
        </aside>

        <main class="pp-b-main">
          <div class="pp-b-stats">
            <div><span>${esc(t('passport.best100'))}</span><b class="pp-num">${esc(f.b100 ? clock(f.b100.seconds) : '—')}</b></div>
            <div><span>${esc(t('passport.sessions'))}</span><b class="pp-num">${UI.num(f.present)}</b></div>
            <div><span>${esc(t('attendance.rate'))}</span><b class="pp-num">${UI.num(f.rate)}%</b></div>
            <div><span>${esc(t('passport.waterTime'))}</span><b class="pp-num">${f.distance === null ? '—' : UI.num(f.distance)}</b></div>
          </div>

          <div class="pp-b-grid">
            <section>
              <h3 class="pp-b-h">${esc(t('passport.skills'))}</h3>
              <div class="pp-b-matrix">
                ${STROKES.map((s) => {
    const r = f.latest[s];
    const v = r ? Math.max(0, Math.min(5, Number(r.stars) || 0)) : 0;
    return `<div class="pp-b-cell"><span>${esc(t('passport.stroke.' + s))}</span>
                    <span class="pp-b-dots">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= v ? 'on' : ''}"></i>`).join('')}</span></div>`;
  }).join('')}
              </div>
            </section>
            <section>
              <h3 class="pp-b-h">${esc(t('passport.timeline'))}</h3>
              <ul class="pp-b-line">
                ${milestones(d, f).map((m) => `<li><b class="pp-num">${UI.num(m.n)}</b> ${esc(t('pp.sessionsDone'))} <em class="pp-num">${esc(m.at ? UI.date(m.at) : '—')}</em></li>`).join('') || `<li class="small muted">${esc(t('passport.noTimeline'))}</li>`}
              </ul>
            </section>
          </div>

          <section class="pp-b-pays">
            <h3 class="pp-b-h">${esc(t('pp.payments'))}</h3>
            <table class="pp-b-table pp-b-paytable">
              <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('payments.amount'))}</th><th>${esc(t('payments.method'))}</th></tr></thead>
              <tbody>${f.pays.slice(0, 6).map((p) => `<tr><td class="pp-num">${esc(UI.dmy(p.paid_on))}</td><td class="pp-num">${esc(UI.money(p.amount))}</td><td>${esc(t('payments.' + p.method))}</td></tr>`).join('') || `<tr><td colspan="3" class="small muted">${esc(t('portal.noPayments'))}</td></tr>`}</tbody>
            </table>
            ${payBlock(f, true)}
          </section>

          <section class="pp-b-chart">
            <h3 class="pp-b-h">${esc(t('passport.chartTitle'))}</h3>
            <div class="pp-b-chartnote small muted">${esc(t('passport.chartSub'))}</div>
            <div class="pp-b-track">${laneTrack(d)}</div>
          </section>
        </main>
      </div>`;
  }

  // ---------------------------------------------------------------- C. the certificate you hang
  function certificate(d) {
    const f = facts(d);
    return `${head(d, 'certificate')}
      <div class="pp-c">
        <div class="pp-c-frame">
          <div class="pp-c-crest">${esc((d.orgName || 'AQUANEX').slice(0, 2).toUpperCase())}</div>
          <div class="pp-c-club">${esc(d.orgName || 'AQUANEX')}</div>
          <div class="pp-c-kicker">${esc(t('pp.certKicker'))}</div>
          <h2 class="pp-c-name">${esc(f.sw.full_name)}</h2>
          <div class="pp-c-sub"><bdi dir="${document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'}">${esc(t('passport.coach'))}: <bdi>${esc(d.coachName || '—')}</bdi></bdi>${f.sw.level ? ` · ${esc(f.sw.level)}` : ''}${f.group ? ` · ${esc(f.group.name)}` : ''}</div>

          <p class="pp-c-line">${t('pp.certLine', {
            n: `<bdi dir="ltr" class="pp-num">${UI.num(f.present)}</bdi>`,
            coach: esc(d.coachName || '—'),
            org: esc(d.orgName || 'AQUANEX'),
            rate: `<bdi dir="ltr" class="pp-num">${UI.num(f.rate)}</bdi>`,
          })}</p>

          <div class="pp-c-mileslabel small muted">${esc(t('pp.milestones'))}</div>
          <div class="pp-c-medals">
            ${milestones(d, f).map((m) => `<div class="pp-c-medal"><span class="pp-c-disc pp-num">${UI.num(m.n)}</span><em>${esc(t('pp.milestoneNth'))}</em><span class="small muted pp-num">${esc(m.at ? UI.date(m.at) : '')}</span></div>`).join('') || `<div class="small muted">${esc(t('passport.noTimeline'))}</div>`}
          </div>

          <div class="pp-c-sign">
            <div class="pp-c-sig"><span class="pp-c-rule"></span><em>${esc(d.coachName || '—')}</em><small>${esc(t('passport.coach'))}</small></div>
            <div class="pp-c-seal" aria-hidden="true"><span>${esc((d.orgName || 'AQUANEX').slice(0, 2).toUpperCase())}</span></div>
            <div class="pp-c-sig"><span class="pp-c-rule"></span><em class="pp-num">${esc(UI.date(UI.localISO(new Date())))}</em><small>${esc(t('common.date'))}</small></div>
          </div>

          <div class="pp-c-foot">
            <div>${subLine(f, d, true)}</div>
            <div>${guardianList(f)}</div>
          </div>
        </div>
      </div>`;
  }


  // ---------------------------------------------------------------- the chosen page:
  // the card's hero, the certificate's frame, and the dossier's dense rows — one page.
  function merged(d) {
    const f = facts(d);
    const miles = allMilestones(d);
    const evs = events(d);
    return `${head(d, 'merged')}
      <div class="pp-m">
        <section class="pp-m-hero">
          <div class="pp-a-seal pp-m-seal" aria-hidden="true"><span>${esc((d.orgName || 'AQUANEX').slice(0, 2).toUpperCase())}</span></div>
          <div class="pp-a-top">
            <div class="pp-a-id">
              <div class="pp-a-club">${esc(d.orgName || 'AQUANEX')}</div>
              <h2>${esc(f.sw.full_name)}</h2>
              <div class="pp-a-meta"><bdi dir="${document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'}">${esc(t('passport.coach'))}: <bdi>${esc(d.coachName || '—')}</bdi></bdi>${f.sw.level ? ` · ${esc(f.sw.level)}` : ''}${f.group ? ` · ${esc(f.group.name)}` : ''}</div>
            </div>
          </div>
          <div class="pp-m-herofoot">
            <div class="pp-m-footmark">${esc(UI.initials(f.sw.full_name))}</div>
            <div class="pp-m-best">
              <div class="pp-a-bestlabel">${esc(t('passport.best100'))}</div>
              <div class="pp-a-bestnum pp-num">${esc(f.b100 ? clock(f.b100.seconds) : '—')}</div>
              <div class="small">${esc(f.b100 ? UI.date(f.b100.recorded_on) : t('passport.noMark'))}</div>
            </div>
            <div class="pp-a-strip pp-m-strip">
              <div><b>${esc(t('passport.age'))}</b><span class="pp-num">${UI.num(UI.age(f.sw.birth_date))}</span></div>
              <div><b>${esc(t('passport.joined'))}</b><span class="pp-num">${esc(d.joinedOn ? UI.date(d.joinedOn) : '—')}</span></div>
            </div>
          </div>
        </section>

        <section class="pp-m-cert">
          <div class="pp-c-crest">${esc((d.orgName || 'AQUANEX').slice(0, 2).toUpperCase())}</div>
          <div class="pp-c-kicker">${esc(t('pp.certKicker'))}</div>
          <div class="pp-m-ribbon">
            <div><span>${esc(t('passport.sessions'))}</span><b class="pp-num">${UI.num(f.present)}</b></div>
            <div><span>${esc(t('attendance.rate'))}</span><b class="pp-num">${UI.num(f.rate)}%</b></div>
            <div><span>${esc(t('passport.waterTime'))}</span><b class="pp-num">${f.distance === null ? '—' : UI.num(f.distance)}</b>
              <em class="small muted">${esc(t('passport.waterTimeMeta'))}</em></div>
          </div>
          <div class="pp-m-medals">
            ${miles.map((m) => `<div class="pp-m-medal ${m.done ? 'done' : ''}">
              <span class="pp-c-disc pp-num">${UI.num(m.n)}</span>
              <em>${esc(t('pp.sessions'))}</em>
              <span class="small muted pp-num">${m.done ? esc(m.at ? UI.date(m.at) : '') : esc(t('pp.notYetLong'))}</span>
            </div>`).join('')}
          </div>
          <div class="pp-m-assess">
            <span class="pp-m-assesstitle">${esc(t('pp.lastAssess'))}</span>
            ${lastAssess(d, f)}
          </div>
          <div class="pp-c-track">
            ${STROKES.map((s) => {
    const r = f.latest[s];
    const v = r ? Math.max(0, Math.min(5, Number(r.stars) || 0)) : 0;
    return `<div class="pp-c-lane"><span>${esc(t('passport.stroke.' + s))}</span><div class="pp-c-rail"><i style="width:${v * 20}%"></i></div><b class="pp-num">${r ? `${UI.num(v)}/5` : '—'}</b></div>`;
  }).join('')}
          </div>
        </section>

        <div class="pp-m-two">
          <section class="pp-a-panel">
            <h3>${esc(t('pp.subscription'))}</h3>
            ${f.sub ? `<table class="pp-b-table no-print">
              <tr><th>${esc(t('packages.title'))}</th><td>${esc(pkgName(d, f.sub) || '—')}</td></tr>
              <tr><th>${esc(t('common.status'))}</th><td><span class="pp-badge pp-badge-${esc(f.sub.status)}">${esc(t('sub.' + f.sub.status))}</span></td></tr>
              <tr><th>${esc(t('swimmers.remaining'))}</th><td class="pp-num">${UI.ratio(f.left, f.sub.sessions_total)}</td></tr>
              ${f.sub.ends_on ? `<tr><th>${esc(t('pp.endsOn'))}</th><td class="pp-num">${esc(UI.date(f.sub.ends_on))}</td></tr>` : ''}
            </table>` : `<div class="small muted">${esc(t('swimmers.noSub'))}</div>`}
          </section>
          <section class="pp-a-panel">
            <h3>${esc(t('pp.guardians'))}</h3>
            ${f.guardians.length ? `<table class="pp-b-table no-print">${f.guardians.map((g) => `<tr>
                <th>${esc(g.full_name)}</th>
                <td class="small muted">${esc(t('relations.' + (g.relation || 'guardian')) || '')}</td>
                <td class="small ${g.user_id ? 'pp-linked' : 'muted'}">${esc(g.user_id ? t('pp.linked') : t('pp.notLinked'))}</td>
              </tr>`).join('')}</table>
              <div class="small muted" style="margin-top:8px">${esc(UI.count(f.guardians.length, 'guardians'))}</div>`
    : `<div class="small muted">${esc(t('swimmers.noGuardian'))}</div>`}
          </section>
        </div>

        <div class="pp-m-two">
          <section class="pp-a-panel">
            <h3>${esc(t('passport.timeline'))}</h3>
            <div class="pp-m-events no-print">${evs.map((e) => `<div class="pp-mile"><em class="pp-num">${esc(UI.date(e.at))}</em><span>${esc(e.text)}</span></div>`).join('') || `<div class="small muted">${esc(t('passport.noTimeline'))}</div>`}</div>
          </section>
          <section class="pp-a-panel pp-m-pays">
            <h3>${esc(t('pp.payments'))}</h3>
            ${f.pays.length ? `<table class="pp-b-table pp-b-paytable no-print">
              <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.amount'))}</th></tr></thead>
              <tbody>${f.pays.slice(0, 5).map((p) => `<tr><td class="pp-num">${esc(UI.dmy(p.paid_on))}</td><td>${esc(t('payments.' + p.method))}</td><td class="pp-num">${esc(UI.money(p.amount))}</td></tr>`).join('')}</tbody>
            </table>
            ${payBlock(f, true, false)}` : `<div class="small muted">${esc(t('portal.noPayments'))}</div>`}
          </section>
        </div>

        <section class="pp-a-panel pp-m-chart">
          <h3>${esc(t('passport.chartTitle'))}</h3>
          <div class="pp-b-track">${laneTrack(d)}</div>
        </section>
      </div>`;
  }

  return { card, dossier, certificate, merged };
})();
