// AQUANEX — swimmer passport: every number here comes from a real row.
// swim_marks (times) + skill_ratings (coach ratings) + attendance. Nothing is invented:
// a swimmer without marks sees an empty state with a button, never a placeholder number.

const Views3 = (() => {
  const t = I18n.t;
  const esc = UI.esc;
  const STROKES = ['free', 'back', 'breast', 'fly'];

  function clock(seconds) {
    const s = Number(seconds);
    if (!s || Number.isNaN(s)) return '—';
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const whole = Math.floor(rest);
    const hundredths = Math.round((rest - whole) * 100);
    const body = `${whole}.${String(hundredths).padStart(2, '0')}`;
    return m > 0 ? `${m}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}` : body;
  }

  function stars(n) {
    const full = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    let out = '';
    for (let i = 0; i < 5; i += 1) out += `<span class="star ${i < full ? 'on' : ''}">★</span>`;
    return `<span class="stars" aria-label="${full}/5">${out}</span>`;
  }

  function bestOf(marks, stroke, distance) {
    const pool = marks.filter((m) => m.stroke === stroke && Number(m.distance_m) === distance);
    if (!pool.length) return null;
    return pool.reduce((a, b) => (Number(b.seconds) < Number(a.seconds) ? b : a));
  }

  function monthsBack(n) {
    const now = new Date();
    const out = [];
    for (let i = n - 1; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return out;
  }

  function chart(marks) {
    const keys = monthsBack(12);
    const points = keys.map((k) => {
      const pool = marks.filter((m) => String(m.recorded_on).startsWith(k) && m.stroke === 'free');
      if (!pool.length) return { k, best: null };
      return { k, best: Math.min(...pool.map((m) => Number(m.seconds))) };
    });
    const known = points.filter((p) => p.best);
    if (known.length < 2) {
      return `<div class="empty"><h3>${esc(t('passport.noChart'))}</h3><p class="muted">${esc(t('passport.noChartHint'))}</p>
        <button class="btn btn-sm" data-action="record-mark">${esc(t('passport.recordMark'))}</button></div>`;
    }
    const w = 640;
    const h = 150;
    const pad = 18;
    const min = Math.min(...known.map((p) => p.best));
    const max = Math.max(...known.map((p) => p.best));
    const span = Math.max(1, max - min);
    const stepX = (w - pad * 2) / (points.length - 1);
    const y = (v) => pad + ((v - min) / span) * (h - pad * 2);
    let line = '';
    let dots = '';
    points.forEach((p, i) => {
      if (!p.best) return;
      const x = pad + stepX * i;
      const yy = y(p.best);
      line += `${line ? 'L' : 'M'}${x.toFixed(1)},${yy.toFixed(1)} `;
      dots += `<circle cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" r="3.4"></circle>`;
    });
    const narrow = (typeof window !== 'undefined' && window.innerWidth < 620);
    const tick = Math.ceil(points.length / (narrow ? 3 : 4));
    const tickIdx = points.map((p, i) => i).filter((i) => i % tick === 0);
    if (tickIdx[tickIdx.length - 1] !== points.length - 1 && points.length - 1 - tickIdx[tickIdx.length - 1] > 1) tickIdx.push(points.length - 1);
    // Phones squeeze the ticks together, so a long English month name would run into its
    // neighbour ("SeptemberDecember"). Arabic month names are already short; English gets
    // its three-letter form on narrow screens.
    const monthLabel = (k) => {
      const full = UI.monthYear(k + '-01').split(' ')[0];
      if (!narrow || I18n.locale() === 'ar') return full;
      return full.slice(0, 3);
    };
    const labels = tickIdx.map((i) => {
      const anchor = i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle';
      return `<text x="${(pad + stepX * i).toFixed(1)}" y="${h - 2}" text-anchor="${anchor}" style="font-size:${narrow ? 24 : 11}px">${esc(monthLabel(points[i].k))}</text>`;
    }).join('');
    // the axis is inverted on purpose: a faster time (fewer seconds) sits higher.
    const topY = pad;
    const botY = h - pad;
    return `<svg class="passport-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(t('passport.chartTitle'))}">
      <line x1="${pad}" y1="${topY}" x2="${w - pad}" y2="${topY}" class="grid"></line>
      <line x1="${pad}" y1="${botY}" x2="${w - pad}" y2="${botY}" class="grid"></line>
      <path d="${line.trim()}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"></path>
      <g class="dots">${dots}</g>
      <g class="axis">${labels}</g>
    </svg>
    <div class="chart-legend small">
      <span><b>${esc(t('passport.fastest'))}</b> ${esc(clock(min))}</span>
      <span><b>${esc(t('passport.slowest'))}</b> ${esc(clock(max))}</span>
    </div>
    <div class="small muted">${esc(t('passport.chartNote'))}</div>`;
  }

  function timeline(d) {
    const { marks, present, sessions } = d;
    const events = [];
    if (sessions > 0) events.push({ at: d.firstSession, key: 'firstSession', text: UI.count(sessions, 'sessions') });
    const firstComp = marks.filter((m) => m.kind === 'competition').slice(-1)[0];
    if (firstComp) events.push({ at: firstComp.recorded_on, key: 'firstComp', text: firstComp.meet_name || t('passport.competition') });
    STROKES.forEach((s) => {
      const b = bestOf(marks, s, s === 'free' ? 100 : 50);
      if (b) events.push({ at: b.recorded_on, key: 'pb', text: `${t('passport.stroke.' + s)} ${b.distance_m}${t('passport.m')} · ${clock(b.seconds)}` });
    });
    [10, 25, 50, 100].forEach((n) => {
      if (present >= n) events.push({ at: d.nthDate[n] || null, key: 'milestone', text: UI.count(n, 'sessions') });
    });
    const list = events.filter((e) => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);
    if (!list.length) return `<div class="empty"><h3>${esc(t('passport.noTimeline'))}</h3><p class="muted">${esc(t('passport.noTimelineHint'))}</p></div>`;
    return `<ul class="timeline">${list.map((e) => `<li>
      <span class="tl-dot"></span>
      <span class="tl-date num">${esc(UI.date(e.at))}</span>
      <span class="tl-text">${esc(e.text)}</span>
    </li>`).join('')}</ul>`;
  }

  function passport(d) {
    const { swimmer, marks, skills, groups, members, attendance } = d;
    const myAtt = attendance.filter((a) => a.swimmer_id === swimmer.id);
    const present = myAtt.filter((a) => a.status === 'present').length;
    const rate = myAtt.length ? Math.round((present / myAtt.length) * 100) : 0;
    const group = (swimmer.groups || [])[0];
    const groupRow = (groups || []).find((g) => group && g.id === group.id);
    const coach = (groupRow && groupRow.coach_member_id ? (members || []).find((m) => m.id === groupRow.coach_member_id) : null) || (d.coachName ? { full_name: d.coachName } : null);
    const slotMinutes = groupRow && groupRow.slots && groupRow.slots.length
      ? groupRow.slots.reduce((sum, s) => {
        const [h1, m1] = String(s.starts_at).split(':').map(Number);
        const [h2, m2] = String(s.ends_at).split(':').map(Number);
        return sum + Math.max(0, (h2 * 60 + m2) - (h1 * 60 + m1));
      }, 0) / groupRow.slots.length
      : 0;
    const distance = slotMinutes ? Math.round((present * slotMinutes) / 10) * 10 : null;
    const best100 = bestOf(marks, 'free', 100);
    const canManage = API.canManage();
    const latest = {};
    skills.forEach((r) => { if (!latest[r.skill]) latest[r.skill] = r; });

    return `
      <div class="between wrap">
        <div class="row">
          <button class="btn btn-icon btn-ghost" data-action="back-swimmers">←</button>
          <div class="section-title"><h1>${esc(t('passport.title'))}</h1><span class="muted">${esc(swimmer.full_name)}</span></div>
        </div>
        <div class="row no-print">
          ${canManage ? `<button class="btn" data-action="record-mark" data-id="${swimmer.id}">+ ${esc(t('passport.recordMark'))}</button>
          <button class="btn" data-action="rate-skill" data-id="${swimmer.id}">${esc(t('passport.rateSkill'))}</button>` : ''}
          <button class="btn btn-primary" data-action="print-passport">${esc(t('passport.print'))}</button>
        </div>
      </div>

      <div class="card passport-head">
        <div class="avatar avatar-lg">${esc(UI.initials(swimmer.full_name))}</div>
        <div class="passport-id">
          <h2>${esc(swimmer.full_name)}</h2>
          <div class="small muted">${esc(d.orgName || '')}</div>
          <div class="passport-facts">
            <span><b>${esc(t('passport.age'))}</b> ${UI.num(UI.age(swimmer.birth_date))}</span>
            <span><b>${esc(t('swimmers.group'))}</b> ${group ? esc(group.name) : '—'}</span>
            <span><b>${esc(t('passport.coach'))}</b> ${coach ? esc(coach.full_name || coach.role) : '—'}</span>
            <span><b>${esc(t('passport.joined'))}</b> ${swimmer.created_at ? esc(UI.date(swimmer.created_at)) : '—'}</span>
          </div>
        </div>
      </div>

      <div class="grid grid-4">
        ${Views1.kpi(t('passport.best100'), best100 ? clock(best100.seconds) : '—', best100 ? UI.date(best100.recorded_on) : t('passport.noMark'))}
        ${Views1.kpi(t('passport.waterTime'), distance === null ? '—' : UI.num(distance), t('passport.waterTimeMeta'))}
        ${Views1.kpi(t('attendance.rate'), rate + '%', UI.count(myAtt.length, 'sessions'), rate)}
        ${Views1.kpi(t('passport.sessions'), UI.num(present), UI.count(present, 'sessions'))}
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h2>${esc(t('passport.skills'))}</h2><div class="spacer"></div>
            <span class="muted small">${esc(t('passport.skillsHint'))}</span></div>
          <div class="card-body stack">
            ${STROKES.map((s) => {
    const r = latest[s];
    return `<div class="skill-row">
                <div class="between"><span>${esc(t('passport.stroke.' + s))}</span>
                  ${r ? `<span class="row" style="gap:8px">${stars(r.stars)}<span class="small muted num">${UI.num(r.stars)} / 5</span></span>` : `<span class="muted small">${esc(t('passport.notAssessed'))}</span>`}</div>
                ${r ? `<div class="small muted">${esc(UI.date(r.assessed_on))}</div>` : ''}
              </div>`;
  }).join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('passport.timeline'))}</h2></div>
          <div class="card-body">${timeline({ marks, present, sessions: myAtt.length, firstSession: myAtt.length ? myAtt[myAtt.length - 1].session_date : null, nthDate: d.nthDate })}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('passport.chartTitle'))}</h2><div class="spacer"></div>
          <span class="muted small">${esc(t('passport.chartSub'))}</span></div>
        <div class="card-body">${chart(marks)}</div>
      </div>

      <div class="passport-print no-print">
        <div>
          <b>${esc(t('passport.printTitle'))}</b>
          <div class="small muted">${esc(t('passport.printHint'))}</div>
        </div>
        <button class="btn btn-primary" data-action="print-passport">${esc(t('passport.print'))}</button>
      </div>`;
  }

  return { passport, clock, stars };
})();
