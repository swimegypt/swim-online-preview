// AQUANEX — views: overview, groups, attendance.

const Views1 = (() => {
  const t = I18n.t;
  const esc = UI.esc;

  function kpi(label, value, meta, pct, hint, trend) {
    const trendHtml = trend && trend.dir
      ? `<div class="trend ${trend.dir}">${trend.dir === 'up' ? '▲' : trend.dir === 'down' ? '▼' : '•'} ${esc(trend.text)} <span class="muted">· ${esc(I18n.t('dash.vsLast'))}</span></div>`
      : '';
    return `<div class="card kpi">
      <div class="label">${esc(label)}</div>
      <div class="value">${esc(value)}</div>
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ''}
      ${pct !== undefined ? `<div class="spark"><i style="width:${Math.max(2, Math.min(100, pct))}%"></i></div>` : ''}
      ${trendHtml}
      ${hint ? `<div class="hint">${esc(hint)}</div>` : ''}
    </div>`;
  }

  function trendOf(now, before) {
    if (!before) return null; // no history yet: show nothing rather than a fake flat line
    const change = Math.round(((now - before) / before) * 100);
    return { dir: change > 0 ? 'up' : change < 0 ? 'down' : 'flat', text: (change > 0 ? '+' : '') + change + '%' };
  }

  function dashboard(d) {
    const { swimmers, groups, attendance, payments, packages, members } = d;
    const month = new Date().toISOString().slice(0, 7);
    const monthAtt = attendance.filter((a) => String(a.session_date).startsWith(month));
    const present = monthAtt.filter((a) => a.status === 'present').length;
    const rate = monthAtt.length ? Math.round((present / monthAtt.length) * 100) : 0;
    const monthPay = payments.filter((p) => String(p.paid_on).startsWith(month));
    const revenue = monthPay.reduce((s, p) => s + Number(p.amount), 0);
    const seats = groups.reduce((s, g) => s + g.capacity, 0);
    const taken = groups.reduce((s, g) => s + g.enrolled, 0);
    const fill = seats ? Math.round((taken / seats) * 100) : 0;

    const now = new Date();
    const prevKey = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);
    const prevAtt = attendance.filter((a) => String(a.session_date).startsWith(prevKey));
    const prevPresent = prevAtt.filter((a) => a.status === 'present').length;
    const prevRate = prevAtt.length ? Math.round((prevPresent / prevAtt.length) * 100) : 0;
    const prevPay = payments.filter((p) => String(p.paid_on).startsWith(prevKey));
    const prevRevenue = prevPay.reduce((sum, p) => sum + Number(p.amount), 0);
    const noGroup = swimmers.filter((s2) => s2.is_active !== false && !s2.groups.length);
    const noCoach = groups.filter((g) => !g.coach_member_id);

    const today = new Date().getDay();
    const todaySlots = groups.flatMap((g) => (g.slots || [])
      .filter((s) => s.day_of_week === today)
      .map((s) => ({ ...s, group: g })))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

    const low = swimmers
      .filter((s) => s.subscription && (s.subscription.sessions_total - s.subscription.sessions_used) <= 2)
      .slice(0, 6);

    const coachCount = new Set(groups.map((g) => g.coach_member_id).filter(Boolean)).size;

    return `
      <div class="section-title"><h1>${esc(t('dash.title'))}</h1><span class="muted">${esc(t('dash.subtitle'))}</span></div>
      <div class="grid grid-4">
        ${kpi(t('dash.swimmers'), UI.num(swimmers.length), t('dash.branches') + ': ' + UI.num(new Set(swimmers.map((s) => s.branch_id).filter(Boolean)).size), undefined, t('dash.hintSwimmers'))}
        ${kpi(t('dash.groups'), UI.num(groups.length), t('dash.coaches') + ': ' + UI.num(coachCount), undefined, t('dash.hintGroups'))}
        ${kpi(t('dash.attendanceRate'), rate + '%', UI.num(monthAtt.length) + ' ' + t('common.sessions'), rate, t('dash.hintRate'), trendOf(rate, prevRate))}
        ${kpi(t('dash.revenue'), UI.money(revenue) + ' ' + t('common.egp'), UI.num(monthPay.length) + ' ' + t('nav.payments'), seats ? fill : 0, t('dash.hintRevenue'), trendOf(revenue, prevRevenue))}
      </div>

      <div class="card alerts-card">
        <div class="card-head">
          <h2>${esc(t('dash.alerts'))}</h2>
          <div class="spacer"></div>
          <span class="muted small">${esc(t('dash.alertsHint'))}</span>
        </div>
        <div class="card-body" style="padding:0">
          ${(low.length || noGroup.length || noCoach.length) ? `<div class="alert-list">
            ${low.length ? `<div class="alert-row"><span class="alert-dot warn"></span><div class="grow"><b>${UI.num(low.length)}</b> ${esc(t('dash.alertLow'))}</div><button class="btn btn-sm" data-action="go" data-route="swimmers">${esc(t('dash.goSwimmers'))}</button></div>` : ''}
            ${noGroup.length ? `<div class="alert-row"><span class="alert-dot warn"></span><div class="grow"><b>${UI.num(noGroup.length)}</b> ${esc(t('dash.alertNoGroup'))}</div><button class="btn btn-sm" data-action="go" data-route="swimmers">${esc(t('dash.goSwimmers'))}</button></div>` : ''}
            ${noCoach.length ? `<div class="alert-row"><span class="alert-dot info"></span><div class="grow"><b>${UI.num(noCoach.length)}</b> ${esc(t('dash.alertNoCoach'))}</div><button class="btn btn-sm" data-action="go" data-route="groups">${esc(t('dash.goGroups'))}</button></div>` : ''}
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
            </table>` : `<div class="empty"><h3>${esc(t('dash.noSessionsToday'))}</h3></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('dash.recentPayments'))}</h2></div>
          <div class="card-body" style="padding:0">
            ${payments.length ? `<table class="table">
              <thead><tr><th>${esc(t('payments.swimmer'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.amount'))}</th></tr></thead>
              <tbody>${payments.slice(0, 6).map((p) => `<tr>
                <td>${esc(p.swimmers?.full_name || '—')}</td>
                <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
                <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
              </tr>`).join('')}</tbody>
            </table>` : `<div class="empty"><h3>${esc(t('payments.noPayments'))}</h3></div>`}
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
                <td class="num"><span class="badge ${left === 0 ? 'badge-absent' : 'badge-excused'}">${UI.num(left)} ${esc(t('common.sessions'))}</span></td>
                <td class="small muted">${esc(s.subscription.packages?.name || '')}</td>
              </tr>`;
            }).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('dash.allGood'))}</h3></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('dash.capacity'))}</h2><div class="spacer"></div><span class="muted small">${UI.ratio(taken, seats)}</span></div>
          <div class="card-body">
            ${groups.map((g) => {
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
    const { groups, branches, members } = d;
    const coachName = (id) => members.find((m) => m.id === id)?.full_name || '—';
    const canManage = API.canManage();
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('groups.title'))}</h1><span class="muted">${esc(t('groups.subtitle'))}</span></div>
        ${canManage ? `<div class="row">
          <button class="btn" data-action="new-branch">+ ${esc(t('groups.newBranch'))}</button>
          <button class="btn btn-primary" data-action="new-group">+ ${esc(t('groups.newGroup'))}</button>
        </div>` : ''}
      </div>
      ${branches.length ? '' : `<div class="card card-pad"><div class="muted small">${esc(t('common.empty'))}</div></div>`}
      <div class="grid grid-3">
        ${groups.map((g) => {
          const pct = g.capacity ? Math.round((g.enrolled / g.capacity) * 100) : 0;
          return `<div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
            <div class="between">
              <div>
                <h2>${esc(g.name)}</h2>
                <div class="small muted">${esc(g.level || '')} · ${esc(g.branches?.name || '')}</div>
              </div>
              <span class="badge ${pct >= 100 ? 'badge-violet' : 'badge-neutral'}">${UI.ratio(g.enrolled, g.capacity)}</span>
            </div>
            <div class="capacity"><div class="bar"><i class="${pct >= 100 ? 'full' : ''}" style="width:${Math.min(100, pct)}%"></i></div>
              <span class="small muted">${pct >= 100 ? esc(t('groups.full')) : UI.num(g.capacity - g.enrolled) + ' ' + esc(t('groups.seats'))}</span>
            </div>
            <div class="stack small">
              <div class="between"><span class="muted">${esc(t('groups.coach'))}</span><span>${esc(coachName(g.coach_member_id))}</span></div>
              <div class="between"><span class="muted">${esc(t('groups.schedule'))}</span>
                <span class="mono">${g.slots.length ? g.slots.map((s) => `${esc(t('groups.daysShort')[s.day_of_week])} ${esc(UI.time(s.starts_at))}`).join(' · ') : esc(t('groups.noSchedule'))}</span>
              </div>
            </div>
            <div class="row">
              <button class="btn btn-sm" data-action="group-attendance" data-id="${g.id}">${esc(t('nav.attendance'))}</button>
              <button class="btn btn-sm btn-ghost" data-action="group-swimmers" data-id="${g.id}">${esc(t('swimmers.title'))}</button>
              ${canManage ? `<button class="btn btn-sm btn-ghost" data-action="edit-group" data-id="${g.id}">${esc(t('common.edit'))}</button>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function attendance(d) {
    const { groups, swimmers, attendance, selectedGroup, selectedDate, members } = d;
    const group = groups.find((g) => g.id === selectedGroup);
    const roster = group ? swimmers.filter((s) => (s.groups || []).some((x) => x.id === group.id)) : [];
    const byKey = new Map(attendance.map((a) => [`${a.group_id}|${a.swimmer_id}|${a.session_date}`, a]));
    const canRecord = API.isStaff();

    const rows = roster.map((s) => {
      const rec = byKey.get(`${selectedGroup}|${s.id}|${selectedDate}`);
      const status = rec?.status || '';
      const btn = (val) => `<button class="att-btn ${status === val ? 'on-' + val : ''}" data-action="mark" data-swimmer="${s.id}" data-status="${val}">${esc(t('attendance.' + val))}</button>`;
      return `<tr>
        <td><div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
          <div><div style="font-weight:650">${esc(s.full_name)}</div><div class="small muted">${esc(s.level || '')}</div></div></div></td>
        <td><div class="row" style="gap:6px">${btn('present')}${btn('absent')}${btn('excused')}</div></td>
        <td class="small muted">${rec ? esc(UI.time(new Date(rec.recorded_at).toISOString().slice(11, 16))) : '—'}</td>
      </tr>`;
    }).join('');

    const recent = attendance.slice(0, 12);

    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('attendance.title'))}</h1><span class="muted">${esc(t('attendance.subtitle'))}</span></div>
        <div class="row">
          <select class="select" data-role="att-group" style="width:220px">
            <option value="">${esc(t('attendance.pickGroup'))}</option>
            ${groups.map((g) => `<option value="${g.id}" ${g.id === selectedGroup ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select>
          <input class="input" type="date" data-role="att-date" value="${esc(selectedDate)}" style="width:170px" aria-label="${esc(t('attendance.date'))}">
          <span class="small muted mono">${esc(UI.date(selectedDate))}</span>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>${group ? esc(group.name) : esc(t('attendance.pickGroup'))}</h2>
          <div class="spacer"></div>
          ${canRecord && roster.length ? `<button class="btn btn-sm btn-ghost" data-action="mark-all">${esc(t('attendance.markAll'))}</button>
          <button class="btn btn-sm btn-primary" data-action="save-attendance">${esc(t('attendance.saveAll'))}</button>` : ''}
        </div>
        <div class="card-body" style="padding:0">
          ${group ? (roster.length ? `<table class="table">
            <thead><tr><th>${esc(t('swimmers.fullName'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('attendance.savedAt'))}</th></tr></thead>
            <tbody>${rows}</tbody></table>` : `<div class="empty"><h3>${esc(t('attendance.noSwimmers'))}</h3></div>`)
            : `<div class="empty"><h3>${esc(t('attendance.pickGroup'))}</h3></div>`}
        </div>
      </div>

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

  return { dashboard, groups, attendance, kpi };
})();
