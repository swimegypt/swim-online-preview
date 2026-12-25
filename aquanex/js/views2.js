// AQUANEX — views: swimmers, swimmer profile, packages, payments, team, parent portal.

const Views2 = (() => {
  const t = I18n.t;
  const esc = UI.esc;

  function swimmers(d) {
    const { swimmers, groups, members } = d;
    const canManage = API.canManage();
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('swimmers.title'))}</h1><span class="muted">${esc(t('swimmers.subtitle'))}</span></div>
        <div class="row">
          <input class="input" data-role="swimmer-search" placeholder="${esc(t('swimmers.searchPlaceholder'))}" style="width:220px">
          ${canManage ? `<button class="btn btn-primary" data-action="new-swimmer">+ ${esc(t('swimmers.newSwimmer'))}</button>` : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-body" style="padding:0">
          <table class="table" id="swimmer-table">
            <thead><tr>
              <th>${esc(t('swimmers.fullName'))}</th>
              <th>${esc(t('swimmers.group'))}</th>
              <th>${esc(t('swimmers.age'))}</th>
              <th>${esc(t('swimmers.remaining'))}</th>
              <th>${esc(t('swimmers.guardian'))}</th>
              <th></th>
            </tr></thead>
            <tbody>
              ${swimmers.map((s) => {
                const left = s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : null;
                return `<tr data-name="${esc(s.full_name.toLowerCase())}">
                  <td><div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
                    <div><div style="font-weight:650">${esc(s.full_name)}</div><div class="small muted">${esc(s.level || '')}</div></div></div></td>
                  <td>${s.groups.length ? s.groups.map((g) => esc(g.name)).join(' · ') : `<span class="muted">—</span>`}</td>
                  <td class="num">${esc(UI.age(s.birth_date))}</td>
                  <td>${left === null ? `<span class="badge badge-neutral">${esc(t('swimmers.noSub'))}</span>`
                    : `<span class="badge ${left === 0 ? 'badge-absent' : left <= 2 ? 'badge-excused' : 'badge-present'}">${UI.ratio(left, s.subscription.sessions_total)}</span>`}</td>
                  <td>${s.guardianList.length ? esc(s.guardianList.map((g) => g.full_name || '—').join(', ')) : `<span class="muted small">${esc(t('swimmers.noGuardian'))}</span>`}</td>
                  <td style="text-align:end"><button class="btn btn-sm" data-action="open-swimmer" data-id="${s.id}">${esc(t('common.edit'))}</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
          ${swimmers.length ? '' : `<div class="empty"><h3>${esc(t('common.empty'))}</h3></div>`}
        </div>
      </div>`;
  }

  function swimmerProfile(d) {
    const { swimmer, attendance, payments, groups, members } = d;
    const left = swimmer.subscription ? swimmer.subscription.sessions_total - swimmer.subscription.sessions_used : null;
    const myAtt = attendance.filter((a) => a.swimmer_id === swimmer.id);
    const present = myAtt.filter((a) => a.status === 'present').length;
    const rate = myAtt.length ? Math.round((present / myAtt.length) * 100) : 0;
    const myPay = payments.filter((p) => p.swimmer_id === swimmer.id);
    const total = myPay.reduce((s, p) => s + Number(p.amount), 0);
    const canManage = API.canManage();
    const parents = members.filter((m) => m.role === 'parent');

    return `
      <div class="between wrap">
        <div class="row">
          <button class="btn btn-icon btn-ghost" data-action="back-swimmers">←</button>
          <div class="section-title"><h1>${esc(swimmer.full_name)}</h1><span class="muted">${esc(t('swimmers.profile'))}</span></div>
        </div>
        ${canManage ? `<div class="row">
          <button class="btn" data-action="link-guardian" data-id="${swimmer.id}">${esc(t('swimmers.linkGuardian'))}</button>
          <button class="btn" data-action="edit-swimmer" data-id="${swimmer.id}">${esc(t('common.edit'))}</button>
          <button class="btn btn-danger" data-action="delete-swimmer" data-id="${swimmer.id}">${esc(t('swimmers.delete'))}</button>
        </div>` : ''}
      </div>

      <div class="grid grid-4">
        ${Views1.kpi(t('swimmers.remaining'), left === null ? '—' : UI.num(left), swimmer.subscription?.packages?.name || t('swimmers.noSub'))}
        ${Views1.kpi(t('attendance.rate'), rate + '%', UI.num(myAtt.length) + ' ' + t('common.sessions'), rate)}
        ${Views1.kpi(t('portal.paid'), UI.money(total) + ' ' + t('common.egp'), UI.num(myPay.length) + ' ' + t('nav.payments'))}
        ${Views1.kpi(t('swimmers.age'), UI.num(UI.age(swimmer.birth_date)), swimmer.level || '')}
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h2>${esc(t('swimmers.subscription'))}</h2></div>
          <div class="card-body stack">
            <div class="between"><span class="muted">${esc(t('swimmers.group'))}</span><span>${swimmer.groups.length ? swimmer.groups.map((g) => esc(g.name)).join(' · ') : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.total'))}</span><span class="num">${swimmer.subscription ? UI.num(swimmer.subscription.sessions_total) : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.used'))}</span><span class="num">${swimmer.subscription ? UI.num(swimmer.subscription.sessions_used) : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.remaining'))}</span><span class="num"><b>${left === null ? '—' : UI.num(left)}</b></span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.guardian'))}</span><span>${swimmer.guardianList.length ? swimmer.guardianList.map((g) => esc(g.full_name || '')).join(', ') : esc(t('swimmers.noGuardian'))}</span></div>
            ${swimmer.medical_notes ? `<div class="between"><span class="muted">${esc(t('swimmers.medical'))}</span><span>${esc(swimmer.medical_notes)}</span></div>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('swimmers.history'))}</h2></div>
          <div class="card-body" style="padding:0;max-height:340px;overflow:auto">
            ${myAtt.length ? `<table class="table"><tbody>${myAtt.slice(0, 12).map((a) => `<tr>
              <td class="num">${esc(UI.date(a.session_date))}</td>
              <td>${UI.badgeFor(a.status)}</td>
            </tr>`).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('common.empty'))}</h3></div>`}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('swimmers.payments'))}</h2></div>
        <div class="card-body" style="padding:0">
          ${myPay.length ? `<table class="table">
            <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.reference'))}</th><th>${esc(t('payments.amount'))}</th></tr></thead>
            <tbody>${myPay.map((p) => `<tr>
              <td class="num">${esc(UI.date(p.paid_on))}</td>
              <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
              <td class="small muted">${esc(p.reference || p.note || '—')}</td>
              <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
            </tr>`).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('payments.noPayments'))}</h3></div>`}
        </div>
      </div>`;
  }

  function packages(d) {
    const { packages, swimmers } = d;
    const canManage = API.canManage();
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('packages.title'))}</h1><span class="muted">${esc(t('packages.subtitle'))}</span></div>
        ${canManage ? `<button class="btn btn-primary" data-action="new-package">+ ${esc(t('packages.newPackage'))}</button>` : ''}
      </div>
      <div class="grid grid-3">
        ${packages.map((p) => `<div class="card card-pad stack">
          <div class="between"><h2>${esc(p.name)}</h2><span class="badge badge-neutral">${UI.num(p.sessions_count)} ${esc(t('common.sessions'))}</span></div>
          <div class="value" style="font-size:28px;font-weight:800">${esc(UI.money(p.price))} <span class="small muted">${esc(t('common.egp'))}</span></div>
          <div class="small muted">${p.validity_days ? esc(t('packages.validity')) + ': ' + UI.num(p.validity_days) : ''}</div>
          ${canManage ? `<button class="btn btn-sm" data-action="assign-package" data-id="${p.id}" data-sessions="${p.sessions_count}">${esc(t('packages.assign'))}</button>` : ''}
        </div>`).join('')}
      </div>`;
  }

  function payments(d) {
    const { payments, swimmers } = d;
    const canManage = API.canManage();
    const month = new Date().toISOString().slice(0, 7);
    const monthTotal = payments.filter((p) => String(p.paid_on).startsWith(month)).reduce((s, p) => s + Number(p.amount), 0);
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('payments.title'))}</h1><span class="muted">${esc(t('payments.subtitle'))}</span></div>
        ${canManage ? `<button class="btn btn-primary" data-action="new-payment">+ ${esc(t('payments.record'))}</button>` : ''}
      </div>
      <div class="grid grid-3">
        ${Views1.kpi(t('payments.thisMonth'), UI.money(monthTotal) + ' ' + t('common.egp'), UI.num(payments.filter((p) => String(p.paid_on).startsWith(month)).length) + ' ' + t('nav.payments'))}
        ${Views1.kpi(t('payments.cash'), UI.money(payments.filter((p) => p.method === 'cash').reduce((s, p) => s + Number(p.amount), 0)) + ' ' + t('common.egp'), '')}
        ${Views1.kpi(t('payments.transfer'), UI.money(payments.filter((p) => p.method === 'transfer').reduce((s, p) => s + Number(p.amount), 0)) + ' ' + t('common.egp'), '')}
      </div>
      <div class="card">
        <div class="card-body" style="padding:0">
          ${payments.length ? `<table class="table">
            <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('payments.swimmer'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.reference'))}</th><th>${esc(t('payments.amount'))}</th></tr></thead>
            <tbody>${payments.map((p) => `<tr>
              <td class="num">${esc(UI.date(p.paid_on))}</td>
              <td>${esc(p.swimmers?.full_name || '—')}</td>
              <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
              <td class="small muted">${esc(p.reference || p.note || '—')}</td>
              <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
            </tr>`).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('payments.noPayments'))}</h3></div>`}
        </div>
      </div>`;
  }

  function team(d) {
    const { members } = d;
    const canManage = API.canManage();
    const me = API.state.session?.user?.id;
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('team.title'))}</h1><span class="muted">${esc(t('team.subtitle'))}</span></div>
        ${canManage ? `<button class="btn btn-primary" data-action="invite-member">+ ${esc(t('team.invite'))}</button>` : ''}
      </div>
      <div class="card">
        <div class="card-body" style="padding:0">
          <table class="table">
            <thead><tr><th>${esc(t('common.name'))}</th><th>${esc(t('team.role'))}</th><th>${esc(t('common.status'))}</th></tr></thead>
            <tbody>${members.map((m) => `<tr>
              <td><div class="row"><div class="avatar">${esc(UI.initials(m.full_name || '?'))}</div>
                <div>${esc(m.full_name || '—')} ${m.user_id === me ? `<span class="small muted">(${esc(t('team.you'))})</span>` : ''}</div></div></td>
              <td><span class="badge badge-violet pill-role">${esc(t('roles.' + m.role))}</span></td>
              <td>${m.is_active ? `<span class="badge badge-present">${esc(t('common.yes'))}</span>` : `<span class="badge badge-neutral">${esc(t('common.no'))}</span>`}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
      </div>`;
  }

  function portal(d) {
    const { swimmers, attendance, payments } = d;
    if (!swimmers.length) {
      return `<div class="section-title"><h1>${esc(t('portal.title'))}</h1></div>
        <div class="card"><div class="empty"><h3>${esc(t('portal.noChildren'))}</h3><p class="muted">${esc(t('portal.noChildrenHint'))}</p></div></div>`;
    }
    return `
      <div class="section-title"><h1>${esc(t('portal.title'))}</h1><span class="muted">${esc(t('portal.subtitle'))}</span></div>
      ${swimmers.map((s) => {
        const left = s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : null;
        const myAtt = attendance.filter((a) => a.swimmer_id === s.id);
        const myPay = payments.filter((p) => p.swimmer_id === s.id);
        return `<div class="card">
          <div class="card-head">
            <div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
              <div><h2>${esc(s.full_name)}</h2><div class="small muted">${s.groups.map((g) => esc(g.name)).join(' · ') || '—'}</div></div></div>
            <div class="spacer"></div>
            <span class="badge ${left === 0 ? 'badge-absent' : 'badge-present'}">${left === null ? esc(t('swimmers.noSub')) : UI.num(left) + ' ' + esc(t('portal.remaining'))}</span>
          </div>
          <div class="grid grid-2" style="padding:20px">
            <div class="stack">
              <h3>${esc(t('portal.schedule'))}</h3>
              ${s.groups.map((g) => {
                const slots = (g.group_sessions || []).slice().sort((a, b) => a.day_of_week - b.day_of_week || a.starts_at.localeCompare(b.starts_at));
                const when = slots.map((x) => `${esc(t('groups.daysShort')[x.day_of_week])} ${esc(UI.time(x.starts_at))}`).join(' · ');
                return `<div class="between small"><span>${esc(g.name)}</span><span class="mono">${when || esc(t('groups.noSchedule'))}</span></div>`;
              }).join('') || `<span class="muted small">—</span>`}
              <h3 style="margin-top:12px">${esc(t('portal.attendance'))}</h3>
              ${myAtt.length ? myAtt.slice(0, 6).map((a) => `<div class="between small"><span class="num">${esc(UI.date(a.session_date))}</span>${UI.badgeFor(a.status)}</div>`).join('') : `<span class="muted small">—</span>`}
            </div>
            <div class="stack">
              <h3>${esc(t('portal.paid'))}</h3>
              ${myPay.length ? myPay.map((p) => `<div class="between small"><span class="num">${esc(UI.date(p.paid_on))}</span><span><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))} · ${esc(t('payments.' + p.method))}</span></div>`).join('') : `<span class="muted small">—</span>`}
            </div>
          </div>
        </div>`;
      }).join('')}`;
  }

  function audit(d) {
    const rows = d.audit || [];
    return `
      <div class="section-title"><h1>${esc(t('audit.title'))}</h1><span class="muted">${esc(t('audit.subtitle'))}</span></div>
      <div class="card">
        <div class="card-body" style="padding:0">
          ${rows.length ? `<table class="table">
            <thead><tr><th>${esc(t('audit.when'))}</th><th>${esc(t('audit.action'))}</th><th>${esc(t('audit.entity'))}</th><th>${esc(t('common.name'))}</th></tr></thead>
            <tbody>${rows.map((r) => `<tr>
              <td class="num"><span>${esc(UI.date(r.at))}</span> <span class="small muted">${esc(UI.time(new Date(r.at).toISOString().slice(11, 16)))}</span></td>
              <td><span class="badge badge-neutral">${esc(r.action)}</span></td>
              <td class="small">${esc(r.entity)}</td>
              <td class="small">${esc((d.people || {})[r.actor] || '—')}</td>
            </tr>`).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('audit.empty'))}</h3></div>`}
        </div>
      </div>`;
  }

  return { swimmers, swimmerProfile, packages, payments, team, portal, audit };
})();
