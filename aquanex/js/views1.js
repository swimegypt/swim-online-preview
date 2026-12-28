// AQUANEX — views: overview, groups, attendance.

const Views1 = (() => {
  const t = I18n.t;
  const esc = UI.esc;

  // one column of facts, all starting from the same edge: label, number, what it counts, how it moved
  function kpi(label, value, meta, pct, hint, trend, unit) {
    const trendHtml = trend && trend.dir
      ? `<div class="trend ${trend.dir}">${trend.dir === 'up' ? '▲' : trend.dir === 'down' ? '▼' : '•'} ${esc(trend.text)}${I18n.locale() === 'ar' ? '' : ' <span class="muted">· ' + esc(I18n.t('dash.vsLast')) + '</span>'}</div>`
      : '';
    return `<div class="card kpi">
      <div class="label">${esc(label)}</div>
      <div class="value"><bdi dir="ltr">${esc(value)}</bdi>${unit ? `<span class="unit">${esc(unit)}</span>` : ''}</div>
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ''}
      ${trendHtml}
    </div>`;
  }

  function trendOf(now, before) {
    if (!before) return null; // no history yet: show nothing rather than a fake flat line
    const change = Math.round(((now - before) / before) * 100);
    const dir = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
    // Arabic reads "أقل 2%" — a trailing minus sign is wrong in RTL, so the word carries the direction
    const text = I18n.locale() === 'ar'
      ? I18n.t(dir === 'up' ? 'dash.trendUp' : dir === 'down' ? 'dash.trendDown' : 'dash.trendFlat').replace('{n}', UI.num(Math.abs(change)))
      : I18n.t(dir === 'up' ? 'dash.trendUp' : dir === 'down' ? 'dash.trendDown' : 'dash.trendFlat').replace('{n}', String(Math.abs(change)));
    return { dir, text };
  }


  function barsChart(points, { height = 120, suffix = '' } = {}) {
    const max = Math.max(1, ...points.map((p) => p.value));
    const w = 560;
    const h = height;
    const pad = 22;
    const gap = 10;
    const bw = (w - pad * 2 - gap * (points.length - 1)) / points.length;
    const bars = points.map((p, i) => {
      const zero = !p.value;
      const bh = zero ? 6 : Math.max(6, Math.round((p.value / max) * (h - pad - 18)));
      const x = pad + i * (bw + gap);
      const y = h - pad - bh;
      return `<g>
        <rect x="${x.toFixed(1)}" y="${y}" width="${bw.toFixed(1)}" height="${bh}" rx="${zero ? 2 : 6}" class="bar-rect${zero ? ' bar-zero' : ''}"></rect>
        <text x="${(x + bw / 2).toFixed(1)}" y="${y - 6}" text-anchor="middle" class="bar-val">${esc(p.label2 || '')}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${h - 6}" text-anchor="middle" class="bar-lbl">${esc(p.label)}</text>
      </g>`;
    }).join('');
    return `<svg class="bars-chart" viewBox="0 0 ${w} ${h}" role="img">
      <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" class="bar-axis"></line>
      ${bars}
    </svg>`;
  }

  function sixMonths(attendance, payments) {
    const points = [];
    const now = new Date();
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = UI.localMonth(d);
      const att = attendance.filter((a) => String(a.session_date).startsWith(key));
      const present = att.filter((a) => a.status === 'present').length;
      const rate = att.length ? Math.round((present / att.length) * 100) : 0;
      const rev = payments.filter((p) => String(p.paid_on).startsWith(key)).reduce((sum, p) => sum + Number(p.amount), 0);
      points.push({
        key,
        label: (I18n.locale() === 'ar'
          ? UI.monthYear(key + '-01').replace(/[\u2066\u2069]/g, '').split(' ')[0]
          : UI.monthYear(key + '-01').split(' ')[0].slice(0, 4)),
        rate,
        rev,
        label2: att.length ? `${rate}%` : '—',
      });
    }
    return points;
  }

  // A coach's home is their own work: the groups they run, what is in the water
  // today, and the swimmers in those groups. The setup checklist, revenue and
  // club-wide alerts are the owner's and manager's, so they never render here.
  function coachDashboard(d) {
    const { swimmers, groups, attendance } = d;
    const month = UI.localMonth();
    const monthAtt = attendance.filter((a) => String(a.session_date).startsWith(month));
    const present = monthAtt.filter((a) => a.status === 'present').length;
    const rate = monthAtt.length ? Math.round((present / monthAtt.length) * 100) : 0;
    const now = new Date();
    const prevKey = UI.localMonth(new Date(now.getFullYear(), now.getMonth() - 1, 15));
    const prevAtt = attendance.filter((a) => String(a.session_date).startsWith(prevKey));
    const prevPresent = prevAtt.filter((a) => a.status === 'present').length;
    const prevRate = prevAtt.length ? Math.round((prevPresent / prevAtt.length) * 100) : 0;
    const activeGroups = groups.filter((g) => g.is_active !== false);
    const seats = activeGroups.reduce((s, g) => s + g.capacity, 0);
    const taken = activeGroups.reduce((s, g) => s + g.enrolled, 0);
    const todayISO = UI.localISO();
    const dow = now.getDay();
    const todaySlots = activeGroups.flatMap((g) => (g.slots || [])
      .filter((s) => s.day_of_week === dow)
      .map((s) => ({ ...s, group: g })))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const todayAtt = attendance.filter((a) => String(a.session_date) === todayISO);
    const marks = (groupId) => {
      const rows = todayAtt.filter((a) => a.group_id === groupId);
      return {
        total: rows.length,
        present: rows.filter((a) => a.status === 'present').length,
        absent: rows.filter((a) => a.status === 'absent').length,
        excused: rows.filter((a) => a.status === 'excused').length,
      };
    };
    const mySwimmers = swimmers.filter((s) => s.is_active !== false);
    const dayName = (n) => (t('groups.daysShort') || [])[n] || '';
    const firstSlot = todaySlots[0];

    const head = `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('dash.title'))}</h1><span class="muted">${esc(t('coach.subtitle'))}</span></div>
        <div class="row wrap" style="gap:6px">
          <button class="btn btn-sm btn-primary" data-action="go" data-route="attendance">${esc(t('dash.quickAttendance'))}</button>
        </div>
      </div>`;

    if (!activeGroups.length) {
      return `${head}
        <div class="card"><div class="empty">
          <h3>${esc(t('coach.noGroups'))}</h3>
          <p class="muted">${esc(t('coach.noGroupsHint'))}</p>
        </div></div>`;
    }

    return `${head}
      <div class="grid grid-4">
        ${kpi(t('coach.mySwimmers'), UI.num(mySwimmers.length), UI.count(activeGroups.length, 'groups'))}
        ${kpi(t('coach.myGroups'), UI.num(activeGroups.length), t('coach.seats', { taken: UI.num(taken), seats: UI.num(seats) }))}
        ${kpi(t('dash.attendanceRate'), rate + '%', UI.count(monthAtt.length, 'attendanceRecords'), rate, t('dash.hintRate'), trendOf(rate, prevRate))}
        ${kpi(t('coach.todaySessions'), UI.num(todaySlots.length), firstSlot ? `${UI.time(firstSlot.starts_at)} – ${UI.time(firstSlot.ends_at)}` : t('dash.noSessionsToday'))}
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('coach.myGroups'))}</h2><div class="spacer"></div><span class="muted small">${esc(t('coach.groupsHint'))}</span></div>
        <div class="card-body" style="padding-top:4px;padding-bottom:4px">
          ${activeGroups.map((g) => {
            const slots = (g.slots || []).map((sl) => `${esc(dayName(sl.day_of_week))} ${esc(UI.time(sl.starts_at))}`).join(' · ');
            return `<div class="between wrap" style="padding:12px 0;border-bottom:1px solid var(--line)">
              <div>
                <div class="row" style="gap:8px"><b>${esc(g.name)}</b><span class="badge badge-neutral">${esc(g.level || '—')}</span></div>
                <div class="small muted">${esc(g.branches?.name || '—')} · ${slots || '—'}</div>
              </div>
              <div class="row" style="gap:12px">
                <span class="small muted">${esc(UI.count(g.enrolled, 'swimmers'))}</span>
                <button class="btn btn-sm" data-action="group-attendance" data-id="${esc(g.id)}">${esc(t('coach.record'))}</button>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('coach.todayAttendance'))}</h2><div class="spacer"></div><span class="badge badge-neutral">${esc(t('common.today'))}</span></div>
        <div class="card-body" style="padding:0">
          ${todaySlots.length ? `<table class="table">
            <thead><tr><th>${esc(t('groups.name'))}</th><th>${esc(t('groups.schedule'))}</th><th>${esc(t('attendance.title'))}</th><th></th></tr></thead>
            <tbody>${todaySlots.map((s) => {
              const m = marks(s.group.id);
              const tally = m.total
                ? `<span class="badge badge-present">${esc(t('attendance.present'))} ${UI.num(m.present)}</span>
                   <span class="badge badge-absent">${esc(t('attendance.absent'))} ${UI.num(m.absent)}</span>
                   ${m.excused ? `<span class="badge badge-excused">${esc(t('attendance.excused'))} ${UI.num(m.excused)}</span>` : ''}`
                : `<span class="muted small">${esc(t('coach.notRecorded'))}</span>`;
              return `<tr>
                <td><b>${esc(s.group.name)}</b><div class="small muted">${esc(s.group.level || '')}</div></td>
                <td class="num">${esc(UI.time(s.starts_at))} – ${esc(UI.time(s.ends_at))}</td>
                <td>${tally}</td>
                <td><button class="btn btn-sm" data-action="group-attendance" data-id="${esc(s.group.id)}">${esc(t('coach.record'))}</button></td>
              </tr>`;
            }).join('')}</tbody>
          </table>` : `<div class="empty" style="text-align:start">
            <h3>${esc(t('dash.noSessionsToday'))}</h3>
            <p class="muted">${esc(t('coach.noSessionHint'))}</p>
            <button class="btn btn-sm" data-action="go" data-route="schedule" style="margin-top:10px">${esc(t('common.openSchedule'))}</button>
          </div>`}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('coach.mySwimmers'))}</h2><div class="spacer"></div><span class="muted small">${esc(UI.count(mySwimmers.length, 'swimmers'))}</span></div>
        <div class="card-body" style="padding:0">
          ${mySwimmers.length ? `<table class="table">
            <thead><tr><th>${esc(t('common.name'))}</th><th>${esc(t('groups.name'))}</th><th>${esc(t('me.remaining'))}</th><th></th></tr></thead>
            <tbody>${mySwimmers.map((s) => {
              const left = s.subscription ? Number(s.subscription.sessions_total) - Number(s.subscription.sessions_used) : null;
              const badge = left === null ? '<span class="muted">—</span>'
                : `<span class="badge ${left === 0 ? 'badge-absent' : left <= 2 ? 'badge-excused' : 'badge-present'}">${esc(UI.count(left, 'sessions'))}</span>`;
              return `<tr>
                <td><div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div><div>${esc(s.full_name)}<div class="small muted">${esc(UI.age(s.birth_date))} ${esc(t('swimmers.years'))} · ${esc(UI.dmy(s.birth_date))}</div></div></div></td>
                <td class="small">${esc((s.groups || []).map((g) => g.name).join(' · ') || '—')}</td>
                <td>${badge}</td>
                <td><button class="btn btn-sm" data-action="open-swimmer" data-id="${esc(s.id)}">${esc(t('coach.openFile'))}</button></td>
              </tr>`;
            }).join('')}</tbody>
          </table>` : `<div class="empty"><h3>${esc(t('coach.noSwimmers'))}</h3><p class="muted">${esc(t('coach.noSwimmersHint'))}</p></div>`}
        </div>
      </div>`;
  }

  function dashboard(d) {
    if (!API.canManage()) return coachDashboard(d);
    const { swimmers, groups, attendance, payments, packages, members } = d;
    const month = UI.localMonth();
    const monthAtt = attendance.filter((a) => String(a.session_date).startsWith(month));
    const present = monthAtt.filter((a) => a.status === 'present').length;
    const rate = monthAtt.length ? Math.round((present / monthAtt.length) * 100) : 0;
    const monthPay = payments.filter((p) => String(p.paid_on).startsWith(month));
    const revenue = monthPay.reduce((s, p) => s + Number(p.amount), 0);
    const activeGroups = groups.filter((g) => g.is_active !== false);
    const seats = activeGroups.reduce((s, g) => s + g.capacity, 0);
    const taken = activeGroups.reduce((s, g) => s + g.enrolled, 0);
    const fill = seats ? Math.round((taken / seats) * 100) : 0;

    const now = new Date();
    const prevKey = UI.localMonth(new Date(now.getFullYear(), now.getMonth() - 1, 15));
    const prevAtt = attendance.filter((a) => String(a.session_date).startsWith(prevKey));
    const prevPresent = prevAtt.filter((a) => a.status === 'present').length;
    const prevRate = prevAtt.length ? Math.round((prevPresent / prevAtt.length) * 100) : 0;
    const prevPay = payments.filter((p) => String(p.paid_on).startsWith(prevKey));
    const prevRevenue = prevPay.reduce((sum, p) => sum + Number(p.amount), 0);
    const noGroup = swimmers.filter((s2) => s2.is_active !== false && !s2.groups.length);
    const noCoach = activeGroups.filter((g) => !g.coach_member_id);

    const today = new Date().getDay();
    const todaySlots = groups.flatMap((g) => (g.slots || [])
      .filter((s) => s.day_of_week === today)
      .map((s) => ({ ...s, group: g })))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

    // next 7 days of scheduled sessions — used when today has none
    const upcoming = [];
    for (let i = 0; i < 7; i += 1) {
      const day = new Date();
      day.setDate(day.getDate() + i);
      const dow = day.getDay();
      const list = groups.flatMap((g) => (g.slots || [])
        .filter((sl) => sl.day_of_week === dow)
        .map((sl) => ({ ...sl, group: g, date: UI.localISO(day) })))
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      if (list.length) upcoming.push({ date: UI.localISO(day), dow, list });
      if (upcoming.length >= 3) break;
    }

    const low = swimmers
      .filter((s) => s.subscription && (s.subscription.sessions_total - s.subscription.sessions_used) <= 2)
      .slice(0, 6);

    const coachCount = new Set(activeGroups.map((g) => g.coach_member_id).filter(Boolean)).size;

    const steps = [
      { key: 'branch', done: (d.branches || []).length > 0 || groups.some((g) => g.branches), route: 'groups' },
      { key: 'coach', done: members.some((m) => m.role === 'coach'), route: 'team' },
      { key: 'group', done: groups.length > 0, route: 'groups' },
      { key: 'swimmer', done: swimmers.length > 0, route: 'swimmers' },
      { key: 'package', done: (packages || []).length > 0, route: 'packages' },
      { key: 'attendance', done: attendance.length > 0, route: 'attendance' },
    ];
    const doneCount = steps.filter((x) => x.done).length;
    const allDone = doneCount === steps.length;

    const canManage0 = API.canManage();
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('dash.title'))}</h1><span class="muted">${esc(t('dash.subtitle'))}</span></div>
        <div class="row wrap" style="gap:6px">
          ${canManage0 ? `<button class="btn btn-sm btn-primary" data-action="new-payment">+ ${esc(t('dash.quickPayment'))}</button>` : ''}
          <button class="btn btn-sm" data-action="go" data-route="attendance">${esc(t('dash.quickAttendance'))}</button>
          ${API.can('swimmers') ? `<button class="btn btn-sm" data-action="new-swimmer">+ ${esc(t('dash.quickSwimmer'))}</button>` : ''}
        </div>
      </div>

      <div class="card onb ${allDone ? 'onb-done' : ''}">
        <div class="card-head">
          <div>
            <h2>${esc(t('onb.title'))}</h2>
            <div class="small muted">${esc(t('onb.subtitle'))}</div>
          </div>
          <div class="spacer"></div>
          <span class="badge ${allDone ? 'badge-present' : 'badge-neutral'}">${esc(t('onb.progress').replace('{done}', UI.num(doneCount)).replace('{total}', UI.num(steps.length)))}</span>
          <button class="btn btn-sm" data-action="toggle-onb">${esc(t(allDone ? 'onb.expand' : 'onb.collapse'))}</button>
        </div>
        <div class="onb-body ${allDone ? 'hidden' : ''}">
          ${steps.map((step, i) => `<button class="onb-step ${step.done ? 'is-done' : ''}" data-action="go" data-route="${step.route}">
            <span class="onb-num">${step.done ? '✓' : UI.num(i + 1)}</span>
            <span class="onb-text"><b>${esc(t('onb.' + step.key))}</b><span>${esc(t('onb.' + step.key + 'Hint'))}</span></span>
            <span class="onb-go">${esc(step.done ? t('onb.done') : t('onb.go'))}</span>
          </button>`).join('')}
        </div>
      </div>
      <div class="grid grid-4">
        ${kpi(t('dash.swimmers'), UI.num(swimmers.length), UI.count(new Set(swimmers.map((s) => s.branch_id).filter(Boolean)).size, 'branches'), undefined, t('dash.hintSwimmers'))}
        ${kpi(t('dash.groups'), UI.num(activeGroups.length), UI.count(coachCount, 'coaches'), undefined, t('dash.hintGroups'))}
        ${kpi(t('dash.attendanceRate'), rate + '%', UI.count(monthAtt.length, 'attendanceRecords'), rate, t('dash.hintRate'), trendOf(rate, prevRate))}
        ${kpi(t('dash.revenue'), UI.money(revenue), UI.count(monthPay.length, 'payments'), seats ? fill : 0, t('dash.hintRevenue'), trendOf(revenue, prevRevenue), t('common.egp'))}
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('dash.sixMonths'))}</h2><div class="spacer"></div>
          <span class="muted small">${esc(t('dash.sixMonthsHint'))}</span></div>
        <div class="card-body">
          ${(() => {
            const series = sixMonths(attendance, payments);
            const hasAny = series.some((p) => p.rate || p.rev);
            if (!hasAny) return `<div class="empty"><h3>${esc(t('dash.noTrend'))}</h3><p class="muted">${esc(t('dash.noTrendHint'))}</p></div>`;
            return barsChart(series.map((p) => ({ ...p, value: p.rate, label2: p.rate ? p.rate + '%' : '0' })));
          })()}
          <div class="trend-legend">
            ${sixMonths(attendance, payments).map((p) => `<div class="trend-col">
              <span class="mono">${esc(UI.money(p.rev))}</span>
              <span class="small muted">${esc(p.label)}</span>
            </div>`).join('')}
          </div>
          <p class="small muted" style="margin:6px 0 0">${esc(t('dash.trendNote'))}</p>
        </div>
      </div>

      <div class="card alerts-card">
        <div class="card-head">
          <h2>${esc(t('dash.alerts'))}</h2>
          <div class="spacer"></div>
          <span class="muted small">${esc(t('dash.alertsHint'))}</span>
        </div>
        <div class="card-body" style="padding:0">
          ${(low.length || noGroup.length || noCoach.length) ? `<div class="alert-list">
            ${low.length ? `<div class="alert-row"><span class="alert-dot warn"></span><div class="grow"><b>${esc(UI.count(low.length, 'swimmers'))}</b> ${esc(t('dash.alertLowShort'))}
              <div class="small muted">${esc(low.slice(0, 3).map((s2) => s2.full_name).join(' · '))}${low.length > 3 ? ` · ${esc(t('dash.andMore', { n: UI.count(low.length - 3, 'swimmers') }))}` : ''}</div></div>
              <button class="btn btn-sm" data-action="go" data-route="swimmers">${esc(t('dash.goSwimmers'))}</button></div>` : ''}
            ${noGroup.length ? `<div class="alert-row"><span class="alert-dot warn"></span><div class="grow"><b>${esc(UI.count(noGroup.length, 'swimmers'))}</b> ${esc(t('dash.alertNoGroup'))}
              <div class="small muted">${esc(noGroup.slice(0, 3).map((s2) => s2.full_name).join(' · '))}${noGroup.length > 3 ? ` · ${esc(t('dash.andMore', { n: UI.count(noGroup.length - 3, 'swimmers') }))}` : ''}</div></div>
              <button class="btn btn-sm" data-action="go" data-route="swimmers">${esc(t('dash.goSwimmers'))}</button></div>` : ''}
            ${noCoach.length ? `<div class="alert-row"><span class="alert-dot info"></span><div class="grow"><b>${esc(UI.count(noCoach.length, 'groups'))}</b> ${esc(t('dash.alertNoCoach'))}</div><button class="btn btn-sm" data-action="go" data-route="groups">${esc(t('dash.goGroups'))}</button></div>` : ''}
          </div>` : `<div class="empty" style="padding:22px"><h3>${esc(t('dash.allGood'))}</h3></div>`}
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head">
            <h2>${esc(t('dash.todaySessions'))}</h2>
            <div class="spacer"></div>
            <span class="badge badge-neutral">${esc(t('common.today'))}</span>
          </div>
          <div class="card-body" style="padding:0">
            ${todaySlots.length ? `<table class="table">
              <thead><tr><th>${esc(t('groups.name'))}</th><th>${esc(t('groups.branch'))}</th><th>${esc(t('groups.schedule'))}</th></tr></thead>
              <tbody>${todaySlots.map((s) => `<tr>
                <td><b>${esc(s.group.name)}</b><div class="small muted">${esc(s.group.level || '')}</div></td>
                <td>${esc(s.group.branches?.name || '—')}</td>
                <td class="num">${esc(UI.time(s.starts_at))} – ${esc(UI.time(s.ends_at))}</td>
              </tr>`).join('')}</tbody>
            </table>` : `<div class="empty" style="text-align:start">
              <h3>${esc(t('dash.noSessionsToday'))}</h3>
              <p class="muted">${esc(t('dash.nextSessionsHint'))}</p>
              ${upcoming.map((u) => `<div class="between small" style="padding:6px 0;border-bottom:1px solid var(--line)">
                <span><b>${esc(t('groups.daysShort')[u.dow])}</b> · ${esc(UI.date(u.date))}</span>
                <span class="mono">${u.list.map((x) => `${esc(x.group.name)} ${esc(UI.time(x.starts_at))}`).join(' · ')}</span>
              </div>`).join('')}
              <button class="btn btn-sm" data-action="go" data-route="attendance" style="margin-top:10px">${esc(t('common.openSchedule'))}</button>
            </div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('dash.recentPayments'))}</h2></div>
          <div class="card-body" style="padding:0">
            ${payments.length ? `<table class="table">
              <thead><tr><th>${esc(t('payments.swimmer'))}</th><th>${esc(t('payments.date'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.amount'))}</th></tr></thead>
              <tbody>${payments.slice(0, 6).map((p) => `<tr>
                <td>${esc(p.swimmers?.full_name || '—')}</td>
                <td class="num small">${esc(UI.date(p.paid_on))}</td>
                <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
                <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
              </tr>`).join('')}</tbody>
            </table>` : `<div class="empty"><h3>${esc(t('payments.noPayments'))}</h3><button class="btn btn-sm" data-action="new-payment">${esc(t('payments.addFirst'))}</button></div>`}
          </div>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h2>${esc(t('dash.lowBalance'))}</h2></div>
          <div class="card-body" style="padding:0">
            ${low.length ? `<table class="table"><tbody>${low.map((s) => {
              const left = s.subscription.sessions_total - s.subscription.sessions_used;
              return `<tr>
                <td><div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div><div>${esc(s.full_name)}</div></div></td>
                <td class="num"><span class="badge ${left === 0 ? 'badge-absent' : 'badge-excused'}">${esc(UI.count(left, 'sessions'))}</span></td>
                <td class="small muted">${esc(s.subscription.packages?.name || '')}</td>
              </tr>`;
            }).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('dash.allGood'))}</h3></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('dash.capacity'))}</h2><div class="spacer"></div><span class="muted small">${UI.ratio(taken, seats)}</span></div>
          <div class="card-body">
            ${activeGroups.map((g) => {
              const pct = g.capacity ? Math.round((g.enrolled / g.capacity) * 100) : 0;
              return `<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:14px">
                <div class="between"><span style="font-weight:650">${esc(g.name)}</span><span class="small muted">${UI.ratio(g.enrolled, g.capacity)}</span></div>
                <div class="capacity"><div class="bar"><i class="${pct >= 100 ? 'full' : ''}" style="width:${Math.min(100, pct)}%"></i></div></div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>`;
  }

  function groups(d) {
    const { branches, members } = d;
    const coachName = (id) => members.find((m) => m.id === id)?.full_name || '—';
    const canManage = API.canManage();
    const sortKey = d.grpSort || 'name';
    const sortDir = d.grpDir || 'asc';
    const sign = sortDir === 'desc' ? -1 : 1;
    const fill = (g) => (g.capacity ? g.enrolled / g.capacity : 0);
    const inGroupLen = (g) => (d.swimmers || []).filter((s) => (s.groups || []).some((x) => x.id === g.id)).length;
    // when is this group next in the water: the soonest slot still ahead of now
    const nextSlot = (g) => {
      const slots = (g.slots || []).filter((x) => x.starts_at);
      const now = new Date();
      let best = null;
      slots.forEach((x) => {
        const [hh, mm] = String(x.starts_at).split(':').map(Number);
        for (let add = 0; add < 8; add += 1) {
          const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, hh || 0, mm || 0, 0, 0);
          if (at.getDay() !== Number(x.day_of_week) || at.getTime() <= now.getTime()) continue;
          if (!best || at < best.at) best = { at, slot: x, today: add === 0 };
          break;
        }
      });
      return best;
    };
    const tab = API.state.grpTab === 'archived' ? 'archived' : 'active';
    const all = (d.groups || []).filter((g) => (tab === 'archived' ? g.is_active === false : g.is_active !== false));
    const archivedCount = (d.groups || []).filter((g) => g.is_active === false).length;
    const groups = all.slice().sort((a, b) => {
      let cmp;
      if (sortKey === 'fill') cmp = fill(a) - fill(b);
      else if (sortKey === 'capacity') cmp = (a.capacity || 0) - (b.capacity || 0);
      else if (sortKey === 'level') cmp = String(a.level || '').localeCompare(String(b.level || ''));
      else cmp = String(a.name).localeCompare(String(b.name));
      return cmp * sign;
    });
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('groups.title'))}</h1><span class="muted">${esc(t('groups.subtitle'))}</span></div>
        <div class="row wrap">
          <select class="select" data-role="grp-sort" style="width:180px" aria-label="${esc(t('groups.sort'))}">
            <option value="name" ${sortKey === 'name' ? 'selected' : ''}>${esc(t('groups.sortName'))}</option>
            <option value="fill" ${sortKey === 'fill' ? 'selected' : ''}>${esc(t('groups.sortFill'))}</option>
            <option value="capacity" ${sortKey === 'capacity' ? 'selected' : ''}>${esc(t('groups.sortCapacity'))}</option>
            <option value="level" ${sortKey === 'level' ? 'selected' : ''}>${esc(t('groups.sortLevel'))}</option>
          </select>
          ${canManage ? `<button class="btn" data-action="new-branch">+ ${esc(t('groups.newBranch'))}</button>
          <button class="btn btn-primary" data-action="new-group">+ ${esc(t('groups.newGroup'))}</button>` : ''}
        </div>
      </div>
      <div class="seg" role="tablist" style="margin-bottom:12px">
        <button class="seg-btn ${tab === 'active' ? 'on' : ''}" data-action="grp-tab" data-tab="active">${esc(t('groups.tabActive'))} · ${esc(UI.num((d.groups || []).filter((g) => g.is_active !== false).length))}</button>
        <button class="seg-btn ${tab === 'archived' ? 'on' : ''}" data-action="grp-tab" data-tab="archived">${esc(t('groups.tabArchived'))} · ${esc(UI.num(archivedCount))}</button>
      </div>
      ${branches.length ? '' : `<div class="card card-pad"><div class="muted small">${esc(t('common.empty'))}</div></div>`}
      ${groups.length ? '' : `<div class="card card-pad"><div class="empty"><h3>${esc(t('common.empty'))}</h3><p class="muted">${esc(t(tab === 'archived' ? 'groups.noArchived' : 'groups.noGroupsYet'))}</p></div></div>`}
      <div class="grid grid-3">
        ${groups.map((g) => {
          const pct = g.capacity ? Math.round((g.enrolled / g.capacity) * 100) : 0;
          return `<div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
            <div class="between">
              <div>
                <h2>${esc(g.name)}</h2>
                <div class="small muted"><span class="group-dot" style="background:${UI.groupColor(g.id)}"></span>${esc(g.level || '')} · ${esc(g.branches?.name || '')}</div>
              </div>
              <span class="badge ${g.is_active === false ? 'badge-absent' : pct >= 100 ? 'badge-violet' : 'badge-neutral'}">${g.is_active === false ? esc(t('common.archived')) : UI.ratio(g.enrolled, g.capacity)}</span>
            </div>
            <div class="capacity"><div class="bar"><i class="${pct >= 100 ? 'full' : ''}" style="width:${Math.min(100, pct)}%"></i></div>
              <span class="small muted">${pct >= 100 ? esc(t('groups.full')) : esc(UI.count(g.capacity - g.enrolled, 'seats'))}</span>
            </div>
            <div class="stack small">
              <div class="between"><span class="muted">${esc(t('groups.coach'))}</span><span>${esc(coachName(g.coach_member_id))}</span></div>
              <div class="between"><span class="muted">${esc(t('groups.schedule'))}</span>
                <span class="mono">${g.slots.length ? g.slots.map((s) => `${esc(t('groups.daysShort')[s.day_of_week])} ${esc(UI.time(s.starts_at))}`).join(' · ') : esc(t('groups.noSchedule'))}</span>
              </div>
              <div class="between"><span class="muted">${esc(t('groups.nextSession'))}</span>
                ${(() => {
                  const nx = nextSlot(g);
                  if (!nx) return `<span class="muted">${esc(t('groups.noSchedule'))}</span>`;
                  return `<span class="row" style="gap:6px">
                    ${nx.today ? `<span class="badge badge-present">${esc(t('groups.nextToday'))}</span>` : ''}
                    <span class="mono">${esc(t('groups.daysShort')[nx.slot.day_of_week])} ${esc(UI.time(nx.slot.starts_at))}</span></span>`;
                })()}
              </div>
            </div>
            ${(() => {
              const inGroup = (d.swimmers || []).filter((s) => (s.groups || []).some((x) => x.id === g.id));
              return `<details class="grp-members">
                <summary>${esc(t('groups.members'))} · ${esc(UI.num(inGroup.length))}</summary>
                <div class="stack small">
                  ${inGroup.length ? inGroup.map((s) => `<div class="between">
                    <span>${esc(s.full_name)}${s.level ? ` · <span class="muted">${esc(s.level)}</span>` : ''}</span>
                    ${canManage ? `<button class="btn btn-sm btn-ghost" data-action="group-remove-swimmer" data-group="${g.id}" data-swimmer="${s.id}">${esc(t('groups.remove'))}</button>` : ''}
                  </div>`).join('') : `<span class="muted">${esc(t('groups.noMembers'))}</span>`}
                  ${canManage ? (inGroup.length >= (g.capacity || 0)
                    ? `<button class="btn btn-sm" data-action="group-full" data-id="${g.id}" aria-disabled="true">${esc(t('groups.full'))}</button>`
                    : `<button class="btn btn-sm" data-action="group-add-swimmer" data-id="${g.id}">+ ${esc(t('groups.addSwimmer'))}</button>`) : ''}
                </div>
              </details>`;
            })()}
            <div class="grp-actions">
              <button class="btn btn-sm btn-primary" data-action="group-attendance" data-id="${g.id}">${esc(t('nav.attendance'))}</button>
              ${canManage && tab !== 'archived' ? (inGroupLen(g) >= (g.capacity || 0)
                ? `<button class="btn btn-sm" data-action="group-full" data-id="${g.id}" aria-disabled="true">${esc(t('groups.full'))}</button>`
                : `<button class="btn btn-sm" data-action="group-add-swimmer" data-id="${g.id}">+ ${esc(t('groups.addSwimmer'))}</button>`) : ''}
              <button class="btn btn-sm" data-action="group-swimmers" data-id="${g.id}">${esc(t('swimmers.title'))}</button>
              ${canManage ? `<details class="row-menu grp-more"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body">
                <button class="btn btn-sm btn-ghost" data-action="edit-group" data-id="${g.id}">${esc(t('common.edit'))}</button>
                <button class="btn btn-sm btn-ghost" data-action="archive" data-kind="group" data-id="${g.id}" data-active="${g.is_active === false ? 'false' : 'true'}">${esc(g.is_active === false ? t('common.restore') : t('common.archive'))}</button>
              </div></details>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function attendance(d) {
    const { swimmers, attendance, selectedDate, members } = d;
    // an archived group takes no new marks, but the history it already has stays open:
    // a sheet nobody can open is a sheet nobody can correct
    // an archived group keeps its sheet readable when it has a history: the coach must still
    // see last month's attendance for a group that was closed. With no rows at all there is
    // nothing to read, so it stays out of the picker.
    const withHistory = new Set((attendance || []).map((a) => a.group_id));
    const groups = (d.groups || []).filter((g) => g.is_active !== false || withHistory.has(g.id));
    const selectedGroup = groups.some((g) => g.id === d.selectedGroup) ? d.selectedGroup : (groups[0] || {}).id;
    const group = groups.find((g) => g.id === selectedGroup);
    const archivedGroup = !!group && group.is_active === false;
    const inGroup = group ? swimmers.filter((s) => (s.groups || []).some((x) => x.id === group.id)) : [];
    // a substitute is here for today only: he is on the sheet because he has a mark,
    // not because he joined the group
    const memberIds = new Set(inGroup.map((s) => s.id));
    const substituteIds = new Set(attendance
      .filter((a) => a.group_id === selectedGroup && a.session_date === selectedDate && !memberIds.has(a.swimmer_id))
      .map((a) => a.swimmer_id));
    const substitutes = swimmers.filter((s) => substituteIds.has(s.id));
    const roster = inGroup.concat(substitutes);
    // a swimmer who left the group keeps the marks already recorded for it; hiding them
    // made the day's sheet disagree with the database
    const rosterIds = new Set(roster.map((s) => s.id));
    const strayRows = group
      ? attendance.filter((a) => a.group_id === group.id && a.session_date === selectedDate && !rosterIds.has(a.swimmer_id))
      : [];
    const nameById = (id) => (swimmers.find((s) => s.id === id) || {}).full_name || '—';
    const byKey = new Map(attendance.map((a) => [`${a.group_id}|${a.swimmer_id}|${a.session_date}`, a]));
    const canRecord = API.isStaff() && !archivedGroup;
    const canManage = API.canManage();
    const canClear = API.canManage() && !archivedGroup;

    const statusOf = (s) => (byKey.get(`${selectedGroup}|${s.id}|${selectedDate}`) || {}).status || '';
    const done = roster.filter((s) => statusOf(s)).length;
    const presentCount = roster.filter((s) => statusOf(s) === 'present').length;
    // a day outside the group's own days still takes a mark (make-up sessions exist), but
    // the screen says so instead of leaving the office to wonder
    // what the mark cost: the subscription it came off, or nothing left to take it from.
    // This is the question the office used to answer by opening three other screens.
    const balanceCell = (rec, s) => {
      if (!rec) return '<span class="muted">—</span>';
      if (rec.owed) return `<span class="badge badge-absent">${esc(t('attendance.owedBadge'))}</span>`;
      if (!rec.subscription_id) return '<span class="muted">—</span>';
      const sub = ((s && s.subscriptions) || []).find((x) => x.id === rec.subscription_id);
      if (!sub) return `<span class="badge badge-neutral">${esc(t('attendance.chargedShort'))}</span>`;
      const left = Math.max(0, Number(sub.sessions_total) - Number(sub.sessions_used));
      return `<span class="badge ${left === 0 ? 'badge-absent' : left <= 2 ? 'badge-excused' : 'badge-present'}">${esc(t('attendance.chargedLeft', { left: UI.num(left), total: UI.num(sub.sessions_total) }))}</span>`;
    };
    const day = d.day || null;
    // the strip belongs to the sheet under it: it counts this group's swimmers for this date,
    // so the numbers always add up to the rows on screen
    const dayCount = { present: 0, absent: 0, excused: 0, sick: 0, owed: 0 };
    roster.forEach((s) => {
      const rec = byKey.get(`${selectedGroup}|${s.id}|${selectedDate}`);
      if (!rec) return;
      if (dayCount[rec.status] != null) dayCount[rec.status] += 1;
      if (rec.owed) dayCount.owed += 1;
    });
    const dayStrip = day ? `<div class="card"><div class="card-body" style="padding:12px 16px">
        <div class="between wrap" style="gap:10px;align-items:center">
          <div class="row wrap" style="gap:8px">
            <span class="badge badge-present">${esc(t('attendance.dayPresent', { n: UI.num(dayCount.present) }))}</span>
            <span class="badge badge-absent">${esc(t('attendance.dayAbsent', { n: UI.num(dayCount.absent) }))}</span>
            <span class="badge badge-excused">${esc(t('attendance.dayExcused', { n: UI.num(dayCount.excused) }))}</span>
            <span class="badge badge-neutral">${esc(t('attendance.daySick', { n: UI.num(dayCount.sick) }))}</span>
            <span class="badge badge-neutral">${esc(t('attendance.dayUnmarked', { n: UI.num(Math.max(0, roster.length - done)) }))}</span>
            ${dayCount.owed ? `<span class="badge badge-absent">${esc(t('attendance.dayOwedOf', { n: UI.num(dayCount.owed) }))}</span>` : ''}
          </div>
          <div class="row wrap" style="gap:8px">
            <span class="badge badge-neutral">${esc(t('attendance.dayIncome', { v: `${UI.money((day.income || {}).total || 0)} ${t('common.egp')}` }))}</span>
            <span class="badge badge-excused">${esc(t('attendance.dayEnding', { n: UI.num((day.ending_soon || []).length) }))}</span>
          </div>
        </div>
      </div></div>` : '';
    const slotDays = ((group && group.slots) || []).map((x) => Number(x.day_of_week));
    const weekday = selectedDate ? new Date(`${selectedDate}T12:00:00`).getDay() : null;
    const offDay = !!group && slotDays.length > 0 && !slotDays.includes(weekday);

    const rows = roster.map((s) => {
      const rec = byKey.get(`${selectedGroup}|${s.id}|${selectedDate}`);
      const status = rec?.status || '';
      // a read-only sheet shows what was recorded; it does not offer buttons that do nothing
      const btn = (val) => (canRecord
        ? `<button class="att-btn ${status === val ? 'on-' + val : ''}" aria-pressed="${status === val ? 'true' : 'false'}" data-action="mark" data-swimmer="${s.id}" data-status="${val}">${esc(t('attendance.' + val))}</button>`
        : (status === val ? `<span class="att-btn on-${val}" aria-disabled="true">${esc(t('attendance.' + val))}</span>` : ''));
      const tap = canRecord && !status;
      return `<tr data-row="${s.id}"${tap ? ` class="row-tap" data-action="row-present" data-swimmer="${s.id}"` : ''}>
        <td><div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
          <div><div style="font-weight:650">${esc(s.full_name)}${s.medical_flag ? ` <span class="badge badge-absent">${esc(t('medical.' + s.medical_flag))}</span>` : ''}${substituteIds.has(s.id) ? ` <span class="badge badge-neutral">${esc(t('attendance.subBadge'))}</span>` : ''}</div><div class="small muted">${s.level ? esc(s.level) : ''}</div></div></div></td>
        <td><div class="row" style="gap:6px">${btn('present')}${btn('absent')}${btn('excused')}${btn('sick')}</div>
          ${tap ? `<div class="tap-hint">${esc(t('attendance.tapPresent'))}</div>` : ''}</td>
        <td>${balanceCell(rec, s)}</td>
        <td class="small muted">${rec ? esc(UI.time(UI.localClock(rec.recorded_at))) : '—'}</td>
      </tr>`;
    }).join('');

    // the day's three lists, by name: who was out, whose package is nearly done, and
    // what the family still owes. The office reads this once instead of opening three screens.
    const dayLists = day ? (() => {
      const outToday = (attendance || []).filter((a) => a.session_date === selectedDate
        && (a.status === 'absent' || a.status === 'excused' || a.status === 'sick'));
      const ending = day.ending_soon || [];
      const owed = day.owed || [];
      const who = (id) => (swimmers.find((x) => x.id === id) || {}).full_name || '—';
      const line = (left, right) => `<div class="between" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
        <span>${left}</span><span class="small">${right}</span></div>`;
      const empty = `<div class="small muted" style="padding:6px 0">${esc(t('attendance.reportEmpty'))}</div>`;
      const col = (title, body) => `<div style="flex:1;min-width:220px">
        <div class="small muted" style="margin-bottom:4px">${esc(title)}</div>${body}</div>`;
      return `<div class="card"><div class="card-head"><h2>${esc(t('attendance.reportTitle'))}</h2><span class="small muted" style="margin-inline-start:8px">${esc(t('attendance.reportScope'))}</span>
          <div class="spacer"></div><span class="badge badge-neutral">${esc(UI.date(selectedDate))}</span></div>
        <div class="card-body"><div class="row wrap" style="gap:24px;align-items:flex-start">
          ${col(t('attendance.reportAbsent'), outToday.length
            ? outToday.map((a) => line(esc(who(a.swimmer_id)), esc(t('attendance.' + a.status)))).join('') : empty)}
          ${col(t('attendance.reportEnding'), ending.length
            ? ending.slice(0, 6).map((e) => line(esc(e.swimmer), esc(t('attendance.reportLeft', { n: UI.num(e.remaining), total: UI.num(e.sessions_total) })))).join('')
              + (ending.length > 6 ? `<div class="small muted" style="padding:6px 0">${esc(t('attendance.reportMore', { n: UI.num(ending.length - 6) }))}</div>` : '')
            : empty)}
          ${col(t('attendance.reportOwed'), owed.length
            ? owed.map((o) => line(
              esc(o.swimmer),
              `<span class="badge badge-absent">${esc(t('attendance.dayOwed', { n: UI.num(o.owed) }))}</span>`
              + (canManage ? ` <button class="btn btn-sm btn-ghost" data-action="settle-owed" data-swimmer="${esc(o.swimmer_id)}">${esc(t('attendance.settleBtn'))}</button>` : '')
            )).join('') : empty)}
        </div></div></div>`;
    })() : '';

    const recent = attendance.slice(0, 12);

    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('attendance.title'))}</h1><span class="muted">${esc(t('attendance.subtitle'))}</span></div>
        <div class="row">
          <select class="select" data-role="att-group" aria-label="${esc(t('attendance.group'))}" style="width:220px">
            <option value="">${esc(t('attendance.pickGroup'))}</option>
            ${groups.map((g) => `<option value="${g.id}" ${g.id === selectedGroup ? 'selected' : ''}>${esc(g.name)}${g.is_active === false ? ' — ' + esc(t('common.archived')) : ''}</option>`).join('')}
          </select>
          ${UI.dateInput({ role: 'att-date', value: selectedDate, style: 'width:170px' })}
        </div>
      </div>

      ${dayStrip}
      <div class="card">
        <div class="card-head">
          <h2>${group ? `<span class="group-dot" style="background:${UI.groupColor(group.id)}"></span>${esc(group.name)}` : esc(t('attendance.pickGroup'))}</h2>
          <div class="spacer"></div>
          <div class="att-actions">
          ${canRecord && roster.length ? `<button class="btn btn-sm" data-action="add-substitute">${esc(t('attendance.subAdd'))}</button>
          <button class="btn btn-sm att-mark-all" data-action="mark-all">${esc(t('attendance.markAll'))}</button>
          <button class="btn btn-sm btn-primary" data-action="save-attendance">${esc(t('attendance.saveAll'))}</button>` : ''}
          ${roster.length ? `<details class="row-menu att-more"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body">
            ${canRecord ? `<button class="btn btn-sm btn-ghost" data-action="mark-range">${esc(t('attendance.markRange'))}</button>` : ''}
            <button class="btn btn-sm btn-ghost" data-action="print-attendance">${esc(t('attendance.printSheet'))}</button>
            <button class="btn btn-sm btn-ghost" data-action="export-attendance">${esc(t('attendance.exportSheet'))}</button>
            <button class="btn btn-sm btn-ghost" data-action="export-att-history">${esc(t('attendance.exportHistory'))}</button>
            ${canRecord ? `<div class="row-menu-sep"></div><button class="btn btn-sm btn-ghost" data-action="mark-all-absent">${esc(t('attendance.markAllAbsent'))}</button>` : ''}
            ${canClear ? `<button class="btn btn-sm btn-ghost btn-danger" data-action="clear-day">${esc(t('attendance.clearDay'))}</button>` : ''}
          </div></details>` : ''}
          </div>
        </div>
        ${archivedGroup ? `<div class="card-body" style="padding:12px 16px 0"><p class="small muted" style="margin:0">${esc(t('attendance.archivedGroup'))}</p></div>` : ''}
        ${offDay ? `<div class="card-body" style="padding:12px 16px 0"><p class="small muted" style="margin:0">${esc(t('attendance.offDay', { days: slotDays.map((n) => t('days.' + n)).join(UI.listSep()) }))}</p></div>` : ''}
        <div class="card-body" style="padding:0">
          ${group && roster.length ? `<div class="lane">
            <div class="lane-summary">${esc(t('attendance.laneSummary', { done: UI.num(done), total: UI.num(roster.length), present: UI.num(presentCount) }))}</div>
            <div class="lane-rope" aria-hidden="true">
              ${roster.map((s) => `<span class="lane-seg lane-${statusOf(s) || 'none'}" data-action="lane-jump" data-swimmer="${s.id}" title=""></span>`).join('')}
            </div>
          </div>` : ''}
          ${group ? (roster.length ? `<table class="table">
            <thead><tr><th>${esc(t('swimmers.fullName'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('attendance.balance'))}</th><th>${esc(t('attendance.savedAt'))}</th></tr></thead>
            <tbody>${rows}</tbody></table>` : `<div class="empty"><h3>${esc(t('attendance.noSwimmers'))}</h3></div>`)
            : `<div class="empty"><h3>${esc(t('attendance.pickGroup'))}</h3></div>`}
          ${strayRows.length ? `<div style="border-top:1px solid var(--line);padding:10px 16px">
            <div class="small muted" style="margin-bottom:6px">${esc(t('attendance.strayTitle'))}</div>
            ${strayRows.map((a) => `<div class="between small"><span>${esc(nameById(a.swimmer_id))}</span><span>${UI.badgeFor(a.status)}</span></div>`).join('')}
          </div>` : ''}
        </div>
      </div>

      ${dayLists}
      ${recent.length ? `<div class="card">
        <div class="card-head"><h2>${esc(t('attendance.recent'))}</h2></div>
        <div class="card-body" style="padding:0">
          <table class="table">
            <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('groups.name'))}</th><th>${esc(t('swimmers.fullName'))}</th><th>${esc(t('common.status'))}</th></tr></thead>
            <tbody>${recent.map((a) => {
              const sw = swimmers.find((s) => s.id === a.swimmer_id);
              const gr = groups.find((g) => g.id === a.group_id);
              return `<tr><td class="num">${esc(UI.date(a.session_date))}</td><td>${esc(gr?.name || '—')}</td>
                <td>${esc(sw?.full_name || '—')}</td><td>${UI.badgeFor(a.status)}</td></tr>`;
            }).join('')}</tbody>
          </table>
        </div>
      </div>` : ''}`;
  }


  // the week at a glance: one column per day, every slot of every active group
  function weekSchedule(d) {
    const { groups, members } = d;
    const coachName = (id) => members.find((m) => m.id === id)?.full_name || '—';
    const days = t('groups.days');
    // the calendar date of each weekday inside the current week (Sunday first)
    const today = new Date();
    const offset = Number(d.weekOffset || 0);
    const sunday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() + offset * 7, 12);
    const weekDate = (dayIndex) => UI.localISO(new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + dayIndex, 12));
    const f = d.filters || {};
    const active = (groups || []).filter((g) => g.is_active !== false)
      .filter((g) => !f.branch || g.branch_id === f.branch)
      .filter((g) => !f.coach || g.coach_member_id === f.coach)
      .filter((g) => !f.group || g.id === f.group);
    const canManage = API.canManage();
    const todayISO = UI.localISO();
    const byDay = days.map((label, i) => {
      const items = [];
      for (const g of active) {
        for (const s of g.slots || []) {
          if (Number(s.day_of_week) !== i) continue;
          items.push({ g, s, date: weekDate(i) });
        }
      }
      items.sort((a, b) => String(a.s.starts_at).localeCompare(String(b.s.starts_at)));
      return { label, items };
    });
    // times are a left-to-right run inside an RTL page: isolate the numbers so the
    // dash never flips and the range always reads start -> end
    const range = (s) => {
      const a = UI.time(s.starts_at);
      if (!s.ends_at) return `<bdi dir="ltr">${esc(a)}</bdi>`;
      const b = UI.time(s.ends_at);
      const split = (x) => {
        const m = String(x).match(/^(.*?)\s*([^\s\d:]+)$/);
        return m ? [m[1].trim(), m[2]] : [String(x).trim(), ''];
      };
      const [ta, ma] = split(a);
      const [tb, mb] = split(b);
      // a time range runs left to right: the earlier time on the left, the later on the right,
      // and the Arabic suffix on their left. An RTL isolate put the start at the end.
      if (ma && ma === mb) return `<span class="tm" dir="ltr">${esc(ma)} <bdi>${esc(ta)} – ${esc(tb)}</bdi></span>`;
      return `<span class="tm" dir="ltr"><bdi>${esc(a)} – ${esc(b)}</bdi></span>`;
    };
    const total = byDay.reduce((n, x) => n + x.items.length, 0);
    const busiest = byDay.slice().sort((a, b) => b.items.length - a.items.length)[0];
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('schedule.title'))}</h1><span class="muted">${esc(t('schedule.subtitle'))}</span></div>
        <div class="row wrap">
          <span class="badge badge-neutral">${esc(UI.count(total, 'sessions'))}</span>
          ${busiest && busiest.items.length ? `<span class="badge badge-violet">${esc(t('schedule.busiest'))}: ${esc(busiest.label)}</span>` : ''}
        </div>
      </div>
      <div class="between wrap sch-bar">
        <div class="row wrap" style="gap:6px">
          <button class="btn btn-sm" data-action="week-prev" aria-label="${esc(t('schedule.prevWeek'))}">${I18n.locale() === 'ar' ? '›' : '‹'}</button>
          <button class="btn btn-sm ${offset === 0 ? 'btn-primary' : ''}" data-action="week-today">${esc(t('schedule.thisWeek'))}</button>
          <button class="btn btn-sm" data-action="week-next" aria-label="${esc(t('schedule.nextWeek'))}">${I18n.locale() === 'ar' ? '‹' : '›'}</button>
          <span class="small muted">${esc(UI.dateRange(UI.localISO(sunday), weekDate(6)))}</span>
          ${offset === 0 ? `<span class="badge badge-present">${esc(t('schedule.weekCurrent'))}</span>` : `<span class="badge badge-neutral">${esc(offset > 0 ? t('schedule.weekAhead', { n: UI.count(offset, 'weeks') }) : t('schedule.weekBack', { n: UI.count(Math.abs(offset), 'weeks') }))}</span>`}
        </div>
        <div class="row wrap" style="gap:6px">
          <select class="select sch-filter" data-role="sch-branch" aria-label="${esc(t('groups.branch'))}">
            <option value="">${esc(t('schedule.allBranches'))}</option>
            ${(d.branches || []).map((b) => `<option value="${b.id}" ${f.branch === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select>
          <select class="select sch-filter" data-role="sch-coach" aria-label="${esc(t('groups.coach'))}">
            <option value="">${esc(t('schedule.allCoaches'))}</option>
            ${(members || []).filter((m) => ['coach', 'manager', 'owner'].includes(m.role)).map((m) => `<option value="${m.id}" ${f.coach === m.id ? 'selected' : ''}>${esc(m.full_name || '')}</option>`).join('')}
          </select>
          <select class="select sch-filter" data-role="sch-group" aria-label="${esc(t('nav.groups'))}">
            <option value="">${esc(t('schedule.allGroups'))}</option>
            ${(groups || []).filter((g) => g.is_active !== false).map((g) => `<option value="${g.id}" ${f.group === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      ${total ? `<div class="week-layout">
        <div class="week-grid">
        ${byDay.map(({ label, items }, i) => `<div class="week-col${items.length ? '' : ' quiet'}${weekDate(i) === todayISO ? ' is-today' : ''}">
          <div class="week-head"><span class="week-day">${esc(label)}</span>
            <span class="small muted mono">${esc(UI.dayMonth(weekDate(i)))}</span>
            ${weekDate(i) === todayISO ? `<span class="badge badge-present">${esc(t('schedule.todayBadge'))}</span>` : ''}
            ${items.length ? `<span class="week-count">${UI.num(items.length)}</span>` : ''}
            ${canManage ? `<button class="btn btn-xs btn-ghost week-add" data-action="slot-add" data-day="${i}" aria-label="${esc(t('schedule.addSession'))}">+</button>` : ''}
          </div>
          ${items.map(({ g, s, date }) => `<div class="week-slot-wrap">
            <button type="button" class="week-slot" style="border-inline-start-color:${UI.groupColor(g.id)}" data-action="slot-attendance" data-group="${g.id}" data-date="${date}" data-past="${date < todayISO ? '1' : '0'}" title="${esc(t('schedule.openAttendance'))}">
              <span class="mono week-time">${range(s)}</span>
              <span class="week-group">${esc(g.name)}</span>
              <span class="small muted">${esc(coachName(g.coach_member_id))}${g.branches?.name ? `<br>${esc(g.branches.name)}` : ''}</span>
            </button>
            ${canManage ? `<span class="slot-tools">
              <button type="button" class="btn btn-xs btn-ghost" data-action="slot-edit" data-slot="${s.id}" data-group="${g.id}" aria-label="${esc(t('schedule.editSession'))}">✎</button>
              <button type="button" class="btn btn-xs btn-ghost" data-action="slot-delete" data-slot="${s.id}" data-group="${g.id}" aria-label="${esc(t('schedule.deleteSession'))}">✕</button>
            </span>` : ''}
          </div>`).join('') || `<div class="small muted week-empty">${esc(t('schedule.free'))}</div>`}
        </div>`).join('')}
        </div>
        <aside class="week-side">
          <div class="card card-pad stack">
            <h2 style="font-size:15px">${esc(offset === 0 ? t('schedule.today') : t('schedule.weekPlan'))}</h2>
            ${(() => {
              const idx = new Date().getDay();
              const list = byDay[idx] ? byDay[idx].items : [];
              return list.length
                ? list.map(({ g, s }) => `<div class="side-row"><span class="mono">${range(s)}</span><span>${esc(g.name)}</span></div>`).join('')
                : `<p class="small muted" style="margin:0">${esc(t('schedule.free'))}</p>`;
            })()}
          </div>
          <div class="card card-pad stack">
            <h2 style="font-size:15px">${esc(t('schedule.load'))}</h2>
            ${(() => {
              const perCoach = {};
              for (const g of active) for (const s of g.slots || []) {
                const n = coachName(g.coach_member_id);
                perCoach[n] = (perCoach[n] || 0) + 1;
              }
              const rows = Object.entries(perCoach).sort((a, b) => b[1] - a[1]).slice(0, 6);
              return rows.length
                ? rows.map(([n, c]) => `<div class="side-row"><span>${esc(n)}</span><span class="badge badge-neutral">${esc(UI.count(c, 'sessions'))}</span></div>`).join('')
                : `<p class="small muted" style="margin:0">${esc(t('schedule.free'))}</p>`;
            })()}
          </div>
        </aside>
      </div>` : `<div class="card card-pad"><div class="empty"><h3>${esc(t('schedule.empty'))}</h3><p class="muted">${esc(t('schedule.emptyHint'))}</p>
        <button class="btn btn-primary" data-action="go" data-route="groups">${esc(t('nav.groups'))}</button></div></div>`}`;
  }

  return { dashboard, groups, attendance, weekSchedule, kpi, barsChart, sixMonths };
})();
