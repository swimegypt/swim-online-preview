// AQUANEX — views: swimmers, swimmer profile, packages, payments, team, parent portal.

const Views2 = (() => {
  const t = I18n.t;
  const esc = UI.esc;

  // who is linked as this swimmer's guardian. A coach may not be allowed to read the member row
  // behind the link (the club roster stays with owners and managers), so when only the link comes
  // back the row still says a guardian exists — the relation — instead of «no guardian linked».
  function guardianLabel(sw) {
    const named = (sw.guardianList || []).filter((g) => g && g.full_name);
    if (named.length) return named.map((g) => g.full_name).join(', ');
    const rel = (sw.guardians || []).map((g) => g && g.relation).filter(Boolean);
    if (rel.length) return rel.map((r) => t('relations.' + r)).join(', ');
    return '';
  }

  // click a column title to sort; click again to flip the arrow
  function sortTh(label, key, table, current, dir, extra = '') {
    const on = current === key;
    const arrow = on ? (dir === 'asc' ? '↑' : '↓') : '';
    return `<th class="sortable ${on ? 'on' : ''} ${extra}"><button type="button" class="sort-btn" data-action="sort" data-table="${table}" data-key="${key}" aria-sort="${on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}">${esc(label)}<span class="sort-arrow">${arrow}</span></button></th>`;
  }

  function swimmers(d) {
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both

    const { groups, members } = d;
    const canManage = API.canManage();
    const filterGroup = d.filterGroup ? (groups || []).find((g) => g.id === d.filterGroup) : null;
    const balance = d.swBalance || '';
    const base0 = filterGroup ? d.swimmers.filter((s) => (s.groups || []).some((g) => g.id === filterGroup.id)) : d.swimmers;
    const left0 = (s) => (s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : -1);
    const base = balance === 'low' ? base0.filter((s) => left0(s) >= 0 && left0(s) <= 2)
      : balance === 'zero' ? base0.filter((s) => left0(s) === 0)
      : base0;
    const sortKey = d.swSort || 'name';
    const sortDir = d.swDir || 'asc';
    const left = (s) => (s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : -1);
    const activeCount = (filterGroup ? 1 : 0) + (balance ? 1 : 0) + (d.swSearch ? 1 : 0);   // sort is a view, not a filter
    const sign = sortDir === 'desc' ? -1 : 1;
    const swimmers = base.slice().sort((a, b) => {
      let cmp;
      if (sortKey === 'left') cmp = left(a) - left(b);
      else if (sortKey === 'age') cmp = (UI.age(a.birth_date) || 0) - (UI.age(b.birth_date) || 0);
      else if (sortKey === 'group') cmp = String((a.groups || []).map((g) => g.name).join(' ')).localeCompare(String((b.groups || []).map((g) => g.name).join(' ')));
      else cmp = String(a.full_name).localeCompare(String(b.full_name));
      return cmp * sign;
    });
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('swimmers.title'))}</h1><span class="muted">${esc(t('swimmers.subtitle'))}</span></div>
        <div class="row wrap" style="min-width:0">
          <button class="btn" data-action="export-swimmers">${esc(t('common.exportCsv'))}</button>
          ${canManage ? `<button class="btn" data-action="bulk-add">${esc(t('swimmers.bulkAdd'))}</button>` : ''}
          ${API.can('swimmers') ? `<button class="btn btn-primary" data-action="new-swimmer">+ ${esc(t('swimmers.newSwimmer'))}</button>` : ''}
        </div>
      </div>
      <div class="sw-filters">
        <input class="input" data-role="swimmer-search" placeholder="${esc(t('swimmers.searchPlaceholder'))}" style="width:320px" aria-label="${esc(t('swimmers.searchPlaceholder'))}">
        <div class="sw-sheet">
          <button type="button" class="sw-sheet-btn" data-action="sw-sheet-toggle" aria-label="${esc(t('swimmers.filters'))}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>${activeCount ? `<span class="sw-badge">${esc(UI.num(activeCount))}</span>` : ''}</button>
          <div class="sw-sheet-panel">
            <div class="sw-sheet-grip" aria-hidden="true"></div>
            <div class="sw-sheet-head"><span>${esc(t('swimmers.filters'))}</span>
              <button type="button" class="sw-sheet-x" data-action="sw-sheet-close" aria-label="${esc(t('common.close'))}">✕</button></div>
            <label class="sw-field"><span>${esc(t('swimmers.group'))}</span>
              <select class="select" data-role="sw-group" aria-label="${esc(t('swimmers.group'))}">
                <option value="">${esc(t('swimmers.allGroups'))}</option>
                ${(groups || []).map((g) => `<option value="${g.id}" ${filterGroup && filterGroup.id === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
              </select></label>
            <label class="sw-field"><span>${esc(t('swimmers.balance'))}</span>
              <select class="select" data-role="sw-balance" aria-label="${esc(t('swimmers.balance'))}">
                <option value="" ${balance === '' ? 'selected' : ''}>${esc(t('swimmers.allBalances'))}</option>
                <option value="low" ${balance === 'low' ? 'selected' : ''}>${esc(t('swimmers.balanceLow'))}</option>
                <option value="zero" ${balance === 'zero' ? 'selected' : ''}>${esc(t('swimmers.balanceZero'))}</option>
              </select></label>
            <label class="sw-field"><span>${esc(t('swimmers.sort'))}</span>
              <select class="select" data-role="sw-sort" aria-label="${esc(t('swimmers.sort'))}">
                <option value="name" ${sortKey === 'name' ? 'selected' : ''}>${esc(t('swimmers.sortName'))}</option>
                <option value="left" ${sortKey === 'left' ? 'selected' : ''}>${esc(t('swimmers.sortLeft'))}</option>
                <option value="age" ${sortKey === 'age' ? 'selected' : ''}>${esc(t('swimmers.sortAge'))}</option>
              </select></label>
            <button class="btn btn-primary sw-sheet-go" data-action="sw-sheet-close">${esc(t('swimmers.showCount').replace('{n}', UI.count(swimmers.length, 'swimmers')))}</button>
            ${activeCount ? `<button class="btn btn-ghost" data-action="sw-clear">${esc(t('common.clearFilters'))}</button>` : ''}
          </div>
        </div>
      </div>
      <div class="sw-count">
        <span>${activeCount ? t('swimmers.ofCount', { n: UI.num(swimmers.length), total: UI.num((d.swimmers || []).length) }) : UI.count(swimmers.length, 'swimmers')}</span>
        ${filterGroup ? `<button class="chip" data-action="go" data-route="swimmers">${esc(filterGroup.name)} <span aria-hidden="true">✕</span></button>` : ''}
        ${balance ? `<button class="chip" data-action="sw-balance-clear">${esc(balance === 'low' ? t('swimmers.balanceLow') : t('swimmers.balanceZero'))} <span aria-hidden="true">✕</span></button>` : ''}
        ${activeCount ? `<button class="chip chip-clear" data-action="sw-clear">${esc(t('common.clearFilters'))}</button>` : ''}
      </div>
      <div class="card">
        <div class="card-body" style="padding:0">
          ${narrow ? `<div class="mobile-list sw-cards">
            ${swimmers.map((s) => {
              const l = s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : null;
              return `<div class="pay-card sw-card" data-action="open-swimmer" data-id="${s.id}" role="button" tabindex="0">
                <div class="between">
                  <span class="row" style="gap:8px"><span class="avatar">${esc(UI.initials(s.full_name))}</span>
                    <b>${esc(s.full_name)}</b></span>
                  ${l === null ? `<span class="badge badge-neutral">${esc(t('swimmers.noSub'))}</span>`
                    : `<span class="badge ${l === 0 ? 'badge-absent' : l <= 2 ? 'badge-excused' : 'badge-present'}">${esc(UI.num(l))} <span class="muted">${esc(t('common.ofN'))}</span> ${esc(UI.num(s.subscription.sessions_total))}</span>`}
                </div>
                <div class="between small muted" style="margin-top:4px">
                  <span>${s.groups.length ? s.groups.map((g) => esc(g.name)).join(' · ') : '—'}</span>
                  <span class="num">${esc(UI.age(s.birth_date))} ${esc(t('swimmers.years'))}</span>
                </div>
                <div class="row" style="justify-content:flex-end;gap:6px;margin-top:6px">
                  <button class="btn btn-sm" data-action="go-passport" data-id="${s.id}">${esc(t('passport.title'))}</button>
                  <button class="btn btn-sm btn-ghost" data-action="open-swimmer" data-id="${s.id}">${esc(t('swimmers.openProfile'))}</button>
                </div>
              </div>`;
            }).join('')}
          </div>` : ''}
          ${narrow ? '' : `<table class="table sw-table" id="swimmer-table">
            <thead><tr>
              ${sortTh(t('swimmers.fullName'), 'name', 'sw', sortKey, sortDir)}
              ${sortTh(t('swimmers.group'), 'group', 'sw', sortKey, sortDir)}
              ${sortTh(t('swimmers.age'), 'age', 'sw', sortKey, sortDir)}
              ${sortTh(t('swimmers.remaining'), 'left', 'sw', sortKey, sortDir)}
              <th>${esc(t('swimmers.guardian'))}</th>
              <th></th>
            </tr></thead>
            <tbody>
              ${swimmers.map((s) => {
                const left = s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : null;
                return `<tr data-name="${esc(s.full_name.toLowerCase())}" data-swimmer-id="${s.id}">
                  <td><div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
                    <div><div style="font-weight:650">${esc(s.full_name)}</div><div class="small muted">${esc(s.level || '')}</div></div></div></td>
                  <td>${s.groups.length ? s.groups.map((g) => esc(g.name)).join(' · ') : `<span class="muted">—</span>`}</td>
                  <td class="num">${esc(UI.age(s.birth_date))}</td>
                  <td>${left === null ? `<span class="badge badge-neutral">${esc(t('swimmers.noSub'))}</span>`
                    : `<span class="badge ${left === 0 ? 'badge-absent' : left <= 2 ? 'badge-excused' : 'badge-present'}">${UI.ratio(left, s.subscription.sessions_total)}</span>`}</td>
                  <td>${guardianLabel(s) ? esc(guardianLabel(s)) : `<span class="muted small">${esc(t('swimmers.noGuardian'))}</span>`}</td>
                  <td style="text-align:end"><div class="row" style="justify-content:flex-end;gap:6px">
                    <button class="btn btn-sm" data-action="go-passport" data-id="${s.id}">${esc(t('passport.title'))}</button>
                    <button class="btn btn-sm" data-action="open-swimmer" data-id="${s.id}">${esc(t('swimmers.openProfile'))}</button>
                  </div></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>`}
          ${swimmers.length ? '' : `<div class="empty"><h3>${esc(t('common.empty'))}</h3><p class="muted">${esc(t('common.emptyHint'))}</p>${API.can('swimmers') ? `<button class="btn btn-sm" data-action="new-swimmer">${esc(t('swimmers.addFirst'))}</button>` : ''}</div>`}
        </div>
      </div>`;
  }

  // one sentence for a subscription's life, shared by the staff profile and the parent portal
  function subStateOf(states, swimmerId) {
    if (!Array.isArray(states)) return undefined;   // not loaded yet
    return states.find((x) => x.swimmer_id === swimmerId) || null;
  }

  function subStatusLine(st, sub) {
    // nothing read yet is not the same as nothing there: say so instead of «no subscription»
    if (st === undefined) return '…';
    if (st && st.status === 'paused' && st.frozen_until) {
      // the chip stays short enough for a phone; the reason is printed under it
      return t('sub.statusFrozen', { date: UI.dmy(st.frozen_until) });
    }
    if (st && st.status === 'cancelled') return t('sub.cancelled');
    if (st && st.exhausted) return t('sub.statusExhausted');
    if (st && (st.status === 'expired' || (st.ends_on_effective && st.ends_on_effective < UI.localISO()))) {
      return t('sub.statusExpired', { date: UI.dmy(st.ends_on_effective || st.ends_on) });
    }
    if (st && st.ends_on_effective) return t('sub.statusActive', { date: UI.dmy(st.ends_on_effective) });
    if (sub && sub.ends_on) return t('sub.statusActive', { date: UI.dmy(sub.ends_on) });
    return t('sub.statusActiveOpen');
  }

  function swimmerProfile(d) {
    const { swimmer, attendance, payments, groups, members } = d;
    const left = swimmer.subscription ? swimmer.subscription.sessions_total - swimmer.subscription.sessions_used : null;
    const myAtt = attendance.filter((a) => a.swimmer_id === swimmer.id);
    const present = myAtt.filter((a) => a.status === 'present').length;
    const rate = myAtt.length ? Math.round((present / myAtt.length) * 100) : 0;
    const myPay = payments.filter((p) => p.swimmer_id === swimmer.id);
    const showAllAtt = !!API.state.showAllAtt;
    const total = myPay.reduce((s, p) => s + Number(p.amount), 0);
    const canManage = API.canManage();
    // a medical note is the family's private information: the office always sees it, a coach
    // only for the swimmers he actually trains
    const meUser = (API.state.session && API.state.session.user) || {};
    const myMember = (d.members || []).find((m) => m.user_id === meUser.id);
    const canSeeMedical = API.canManage() || (!!myMember && (d.swimmer.groups || []).some((g) => g.coach_member_id === myMember.id));
    const parents = members.filter((m) => m.role === 'parent');
    const subState = subStateOf(d.states, swimmer.id);

    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both
    const payTable = () => `<table class="table inv-table-only">
      <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.reference'))}</th><th>${esc(t('payments.amount'))}</th><th></th></tr></thead>
      <tbody>${myPay.map((p) => `<tr>
        <td class="num">${esc(UI.date(p.paid_on))}</td>
        <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
        <td class="small muted">${esc(p.reference || p.note || '—')}</td>
        <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
        <td style="text-align:end"><div class="row" style="gap:6px;justify-content:flex-end">
          <button class="btn btn-sm btn-ghost" data-action="print-receipt" data-id="${p.id}">${esc(t('payments.receipt'))}</button>
          ${canManage ? `<details class="row-menu"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body"><button class="btn btn-sm btn-ghost" data-action="refund-payment" data-id="${p.id}">${esc(t('refund.action'))}</button><button class="btn btn-sm btn-ghost" data-action="delete-payment" data-id="${p.id}">${esc(t('common.delete'))}</button>${rfLine(p)}</div></details>` : ''}</div></td>
      </tr>`).join('')}</tbody></table>`;
    const payCards = () => `<div class="inv-cards">${myPay.map((p) => `<div class="inv-card">
      <div class="between">
        <span class="num small muted">${esc(UI.dmy(p.paid_on))}</span>
        <span class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</span>
      </div>
      <div class="between small muted">
        <span>${esc(t('payments.method'))}: ${esc(t('payments.' + p.method))}</span>
        <span>${esc(p.reference || p.note || '')}</span>
      </div>
      ${canManage ? `<details class="row-menu"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body"><button class="btn btn-sm btn-ghost" data-action="refund-payment" data-id="${p.id}">${esc(t('refund.action'))}</button><button class="btn btn-sm btn-ghost" data-action="delete-payment" data-id="${p.id}">${esc(t('common.delete'))}</button>${rfLine(p)}</div></details>` : ''}
    </div>`).join('')}</div>`;
    const paymentsBlock = myPay.length ? (narrow ? payCards() : payTable())
      : `<div class="empty"><h3>${esc(t('payments.noPayments'))}</h3><button class="btn btn-sm" data-action="new-payment">${esc(t('payments.addFirst'))}</button></div>`;
    return `
      <div class="between wrap">
        <div class="row">
          <button class="btn btn-icon btn-ghost" data-action="back-swimmers">←</button>
          <div class="section-title"><h1>${esc(swimmer.full_name)}</h1><span class="muted">${esc(t('swimmers.profile'))}</span></div>
        </div>
        <div class="row">
          <button class="btn btn-primary" data-action="go-passport" data-id="${swimmer.id}">${esc(t('passport.title'))}</button>
          ${canManage ? `<button class="btn" data-action="manage-groups" data-id="${swimmer.id}">${esc(t('groups.manage'))}</button>
          <button class="btn" data-action="link-guardian" data-id="${swimmer.id}">${esc(t('swimmers.linkGuardian'))}</button>
          ${API.can('swimmers') ? `<button class="btn" data-action="edit-swimmer" data-id="${swimmer.id}">${esc(t('common.edit'))}</button>` : ''}
          <button class="btn btn-danger" data-action="delete-swimmer" data-id="${swimmer.id}">${esc(t('swimmers.delete'))}</button>` : ''}
        </div>
      </div>

      <div class="grid grid-4">
        ${Views1.kpi(t('swimmers.remaining'), left === null ? '—' : UI.num(left), swimmer.subscription ? t('swimmers.outOf', { total: UI.num(swimmer.subscription.sessions_total) }) : t('swimmers.noSub'))}
        ${Views1.kpi(t('attendance.rate'), rate + '%', UI.count(myAtt.length, 'sessions'), rate)}
        ${Views1.kpi(t('portal.paid'), UI.money(total) + ' ' + t('common.egp'), UI.count(myPay.length, 'payments'))}
        ${Views1.kpi(t('swimmers.age'), UI.num(UI.age(swimmer.birth_date)), swimmer.level || '')}
      </div>

      ${(() => {
        const fullGroups = (swimmer.groups || []).map((g) => (groups || []).find((x) => x.id === g.id) || g);
        const coaches = [...new Set(fullGroups.map((g) => (members || []).find((m) => m.id === g.coach_member_id)?.full_name).filter(Boolean))];
        const branches = [...new Set(fullGroups.map((g) => g.branches?.name).filter(Boolean))];
        const now = new Date();
        let next = null;
        fullGroups.forEach((g) => (g.slots || []).forEach((slot) => {
          const [h, mi] = String(slot.starts_at).split(':').map(Number);
          const d = new Date(now);
          d.setDate(d.getDate() + ((slot.day_of_week - d.getDay() + 7) % 7));
          d.setHours(h, mi, 0, 0);
          if (d <= now) d.setDate(d.getDate() + 7);
          if (!next || d < next.at) next = { at: d, group: g.name, at2: slot.starts_at };
        }));
        // a frozen package is still the swimmer's current one, so it is listed here too
        const subsKnown = Array.isArray(swimmer.subscriptions);
        const actives = (swimmer.subscriptions || []).filter((x) => x.status === 'active' || x.status === 'paused');
        return `<div class="card">
          <div class="card-head"><h2>${esc(t('swimmers.coachBranch'))}</h2><div class="spacer"></div>
            ${actives.length > 1 ? `<span class="badge badge-excused">${esc(t('swimmers.overlapWarn'))}</span>` : ''}</div>
          <div class="card-body stack">
            <div class="between"><span class="muted">${esc(t('groups.coach'))}</span><span>${coaches.length ? coaches.map(esc).join(' · ') : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('groups.branch'))}</span><span>${branches.length ? branches.map(esc).join(' · ') : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.nextSession'))}</span><span>${next ? `${esc(t('groups.daysShort')[next.at.getDay()])} ${esc(UI.time(next.at2))} · ${esc(next.group)}` : esc(t('swimmers.noNext'))}${subState && subState.status === 'paused' && subState.frozen_until ? ` <span class="small muted">(${esc(t('sub.afterFreeze', { date: UI.dmy(subState.frozen_until) }))})</span>` : ''}</span></div>
            <div class="stack" style="gap:6px">
              <span class="muted small">${esc(t('swimmers.activeSubs'))} · ${subsKnown ? `${esc(UI.num(actives.filter((x) => x.status === 'active' && !(Number(x.sessions_total) > 0 && Number(x.sessions_used) >= Number(x.sessions_total))).length))} ${esc(t('sub.activeWord'))}` : '…'}${subsKnown && actives.some((x) => x.status === 'paused') ? ` · ${esc(UI.num(actives.filter((x) => x.status === 'paused').length))} ${esc(t('sub.frozenWord'))}` : ''}</span>
              ${!subsKnown ? `<span class="small muted">…</span>`
                : (actives.length || (swimmer.subscription && ['cancelled', 'expired'].includes(swimmer.subscription.status))) ? (actives.length ? actives : [swimmer.subscription]).map((x) => `<div class="between small">
                <span>${esc(x.packages?.name || t('swimmers.subscription'))} · ${esc(UI.dmy(x.starts_on))}${x.status === 'paused' ? ` <span class="badge badge-frozen">${esc(t('sub.paused'))}</span>` : ''}</span>
                <span class="num">${esc(UI.num(x.sessions_used))} <span class="muted">${esc(t('common.ofN'))}</span> ${esc(UI.num(x.sessions_total))}</span>
              </div>`).join('') : `<span class="small muted">${esc(t('swimmers.noSub'))}</span>`}
            </div>
          </div>
        </div>`;
      })()}

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h2>${esc(t('swimmers.subscription'))}</h2>
            ${canManage ? `<div class="spacer"></div><div class="row wrap" style="gap:6px">
              ${swimmer.subscription ? `<button class="btn btn-sm" data-action="freeze-subscription" data-id="${swimmer.subscription.id}">${esc(t('sub.freeze'))}</button>
              <button class="btn btn-sm" data-action="extend-subscription" data-id="${swimmer.subscription.id}">${esc(t('sub.extend'))}</button>
              ${subState && subState.status === 'paused' ? `<button class="btn btn-sm" data-action="resume-subscription" data-id="${swimmer.subscription.id}">${esc(t('sub.resume'))}</button>` : ''}
              <button class="btn btn-sm" data-action="edit-subscription" data-id="${swimmer.subscription.id}" data-swimmer="${swimmer.id}">${esc(t('swimmers.editSub'))}</button>` : ''}
              <button class="btn btn-sm" data-action="pay-for-swimmer" data-id="${swimmer.id}">${esc(t('payments.record'))}</button>
            </div>` : ''}</div>
          <div class="card-body stack">
            <div class="between"><span class="muted">${esc(t('sub.state'))}</span>
              <span class="badge ${subState && subState.status === 'paused' ? 'badge-frozen' : subState && subState.exhausted ? 'badge-finished' : 'badge-present'}">${esc(subStatusLine(subState, swimmer.subscription))}</span></div>
            ${subState && subState.status === 'paused' && subState.frozen_reason ? `<div style="margin-top:-2px;font-size:13.5px;color:var(--ink-2)">${esc(t('sub.freezeReason', { reason: subState.frozen_reason }))}</div>` : ''}
            <div class="between"><span class="muted">${esc(t('swimmers.group'))}</span><span>${swimmer.groups.length ? swimmer.groups.map((g) => esc(g.name)).join(' · ') : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.total'))}</span><span class="num">${swimmer.subscription ? UI.num(swimmer.subscription.sessions_total) : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.used'))}</span><span class="num">${swimmer.subscription ? UI.num(swimmer.subscription.sessions_used) : '—'}</span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.remaining'))}</span><span class="num"><b>${left === null ? '—' : UI.num(left)}</b></span></div>
            <div class="between"><span class="muted">${esc(t('swimmers.guardian'))}</span><span>${esc(guardianLabel(swimmer) || t('swimmers.noGuardian'))}${(() => {
              const g = (swimmer.guardianList || []).find((x) => x) || {};
              return ` <button class="btn btn-sm" data-action="wa-guardian" data-phone="${esc(g.phone || '')}" data-name="${esc(g.full_name || '')}" data-swimmer="${esc(swimmer.full_name)}">${esc(t('whatsapp.action'))}</button>`;
            })()}</span></div>
            ${(canSeeMedical && (swimmer.medical_notes || swimmer.medical_flag)) ? `<div class="between"><span class="muted">${esc(t('swimmers.medical'))}</span><span>${swimmer.medical_flag ? `<span class="badge badge-absent">${esc(t('medical.' + swimmer.medical_flag))}</span> ` : ''}${esc(swimmer.medical_notes || '')}</span></div>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('swimmers.history'))}</h2><div class="spacer"></div>
            ${myAtt.length > 12 ? `<button class="btn btn-sm btn-ghost" data-action="toggle-attendance">${esc(showAllAtt ? t('swimmers.showLess') : t('swimmers.allAttendance'))}</button>` : ''}</div>
          <div class="card-body" style="padding:0;max-height:340px;overflow:auto">
            ${myAtt.length ? `<table class="table"><tbody>${myAtt.slice(0, showAllAtt ? myAtt.length : 12).map((a) => `<tr>
              <td class="num">${esc(UI.date(a.session_date))}</td>
              <td>${UI.badgeFor(a.status)}</td>
            </tr>`).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('common.empty'))}</h3><p class="muted">${esc(t('common.emptyHint'))}</p></div>`}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('swimmers.payments'))}</h2></div>
        <div class="card-body" style="padding:0">
          ${paymentsBlock}
        </div>
      </div>`;
  }

  function packages(d) {
    const { packages } = d;
    const canManage = API.canManage();
    const en = I18n.locale() === 'en';
    const shown = packages.map((p) => ({
      ...p,
      name: en && p.name_en ? p.name_en : p.name,
      description: en && p.description_en ? p.description_en : p.description,
      features: en && (p.features_en || []).length ? p.features_en : (p.features || []),
    }));
    const tab = API.state.pkgTab === 'archived' ? 'archived' : 'live';
    const live = shown.filter((p) => p.is_active !== false);
    const archived = shown.filter((p) => p.is_active === false);
    const card = (p) => `<div class="card card-pad stack pkg${p.is_featured ? ' pkg-featured' : ''}${p.is_active === false ? ' pkg-archived' : ''}">
      <div class="between">
        <h2>${esc(p.name)}</h2>
        ${p.is_featured ? `<span class="badge badge-violet">${esc(t('packages.featured'))}</span>` : ''}
      </div>
      <div class="value num" style="font-size:28px;font-weight:800">${esc(UI.money(p.price))} <span class="small muted">${esc(t('common.egp'))}</span></div>
      <div class="row wrap small muted" style="gap:8px">
        <span class="badge ${p.is_active === false ? 'badge-absent' : 'badge-neutral'}">${esc(UI.count(p.sessions_count, 'sessions'))}</span>
        ${p.validity_days ? `<span>${esc(t('packages.validFor').replace('{n}', UI.count(p.validity_days, 'days')))}</span>` : ''}
        ${(d.subsByPackage || {})[p.id] ? `<span class="badge badge-present">${esc(t('packages.liveSubs', { n: UI.count((d.subsByPackage || {})[p.id], 'subs') }))}</span>` : ''}
      </div>
      ${p.description ? `<p class="pkg-desc">${esc(p.description)}</p>` : ''}
      ${(p.features || []).length ? `<ul class="pkg-features">${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      <div class="between small" style="border-top:1px solid var(--line);padding-top:8px">
        <span class="muted">${esc(t('packages.revenue'))}</span>
        <span class="num">${esc(UI.money(((d.revenue || {})[p.id] ?? (d.revenue || {})[p.name]) || 0))} ${esc(t('common.egp'))}</span>
      </div>
      <div class="row wrap" style="margin-top:auto;gap:8px">
        ${p.is_active === false ? '' : `<button class="btn btn-sm" data-action="assign-package" data-id="${p.id}" data-sessions="${p.sessions_count}">${esc(t('packages.assign'))}</button>`}
        ${canManage ? `<button class="btn btn-sm" data-action="edit-package" data-id="${p.id}">${esc(t('common.edit'))}</button>
        <button class="btn btn-sm" data-action="archive" data-kind="package" data-id="${p.id}" data-active="${p.is_active === false ? 'false' : 'true'}">${esc(p.is_active === false ? t('common.restore') : t('common.archive'))}</button>` : ''}
      </div>
    </div>`;
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('packages.title'))}</h1><span class="muted">${esc(t('packages.subtitle'))}</span></div>
        ${canManage ? `<button class="btn btn-primary" data-action="new-package">+ ${esc(t('packages.newPackage'))}</button>` : ''}
      </div>
      <div class="seg" role="tablist" style="margin-bottom:12px">
        <button class="seg-btn ${tab === 'live' ? 'on' : ''}" data-action="pkg-tab" data-tab="live">${esc(t('packages.tabLive'))} · ${esc(UI.num(live.length))}</button>
        <button class="seg-btn ${tab === 'archived' ? 'on' : ''}" data-action="pkg-tab" data-tab="archived">${esc(t('groups.tabArchived'))} · ${esc(UI.num(archived.length))}</button>
      </div>
      ${tab === 'archived'
        ? (archived.length ? `<div class="grid grid-3">${archived.map(card).join('')}</div>` : `<div class="card card-pad"><div class="empty"><h3>${esc(t('packages.noArchived'))}</h3></div></div>`)
        : (live.length ? `<div class="grid grid-3">${live.map(card).join('')}</div>` : `<div class="card card-pad"><div class="empty"><h3>${esc(t('packages.empty'))}</h3><p class="muted">${esc(t('common.emptyHint'))}</p></div></div>`)}`;
  }
  function payments(d) {
    const rfOf = (p) => ((d.refundsByPayment || {})[p.id] || []);
    const rfLine = (p) => rfOf(p).map((r) => `<div class="small muted" style="display:flex;gap:6px;align-items:center">${esc(t('refund.row'))} ${esc(UI.money(r.amount))} · ${esc(r.reason || '')}<button class="btn btn-sm btn-ghost" data-action="delete-refund" data-id="${esc(r.id)}" aria-label="${esc(t('common.remove'))}">✕</button></div>`).join('');
    const rfBadge = (p) => rfOf(p).length ? ` <span class="badge badge-excused">${esc(t('refund.row'))}</span>` : '';
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both

    const { swimmers } = d;
    const canManage = API.canManage();
    const month = UI.localMonth();
    const f = d.payFilter || {};
    const q = (f.q || '').trim().toLowerCase();
    const all = d.payments || [];
    const rows = all.filter((p) => {
      if (f.method && p.method !== f.method) return false;
      if (f.month && !String(p.paid_on).startsWith(f.month)) return false;
      if (!q) return true;
      const name = (p.swimmers?.full_name || '').toLowerCase();
      return name.includes(q) || String(p.reference || '').toLowerCase().includes(q) || String(p.note || '').toLowerCase().includes(q);
    });
    const pSort = d.paySort || 'date';
    const pDir = d.payDir || 'desc';
    const pSign = pDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      let cmp;
      if (pSort === 'amount') cmp = Number(a.amount) - Number(b.amount);
      else if (pSort === 'swimmer') cmp = String(a.swimmers?.full_name || '').localeCompare(String(b.swimmers?.full_name || ''));
      else if (pSort === 'method') cmp = String(a.method || '').localeCompare(String(b.method || ''));
      else if (pSort === 'reference') cmp = String(a.reference || '').localeCompare(String(b.reference || ''));
      else cmp = String(a.paid_on).localeCompare(String(b.paid_on));
      return cmp * pSign;
    });
    const monthTotal = all.filter((p) => String(p.paid_on).startsWith(month)).reduce((s, p) => s + Number(p.amount), 0);
    const months = [...new Set(all.map((p) => String(p.paid_on).slice(0, 7)))].sort().reverse();
    const shownTotal = rows.reduce((s, p) => s + Number(p.amount), 0);
    // one period for the whole screen: the three numbers answer the same question
    const period = d.payPeriod === 'all' ? 'all' : 'month';
    const periodRows = period === 'all' ? all : all.filter((p) => String(p.paid_on).startsWith(month));
    const periodTotal = periodRows.reduce((sum, p) => sum + Number(p.amount), 0);
    const periodAvg = periodRows.length ? Math.round(periodTotal / periodRows.length) : 0;
    const monthName = UI.monthYear(month + '-01').replace(/[\u2066\u2069]/g, '').split(' ')[0];
    const days = periodRows.map((p) => String(p.paid_on).slice(0, 10)).sort();
    // the whole phrase is one isolate: a range is read as a phrase, not as parts the bidi
    // algorithm may reorder, which is what turned "1–4 ديسمبر 2026" into "ديسمبر 2026 1–4"
    const lastPaid = days.length ? days[days.length - 1] : null;
    const periodRange = period === 'all'
      ? t('payments.sinceFirst')
      : (lastPaid ? `\u2067${t('payments.lastPayment')}: ${UI.date(lastPaid)}\u2069` : t('payments.sinceFirst'));
    const periodNote = period === 'all' ? '' : `${t('payments.inMonth')} ${monthName}`;
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('payments.title'))}</h1><span class="muted">${esc(t('payments.subtitle'))}</span></div>
        <div class="row wrap">
          <button class="btn" data-action="export-payments">${esc(t('common.exportCsv'))}</button>
          ${canManage ? `<button class="btn btn-primary" data-action="new-payment">+ ${esc(t('payments.record'))}</button>` : ''}
        </div>
      </div>
      <div class="pay-period" role="group" aria-label="${esc(t('payments.periodLabel'))}">
        <button class="seg ${period === 'month' ? 'on' : ''}" data-action="pay-period" data-period="month">${esc(t('payments.thisMonth'))}</button>
        <button class="seg ${period === 'all' ? 'on' : ''}" data-action="pay-period" data-period="all">${esc(t('payments.allTime'))}</button>
      </div>
      <div class="card pay-sum">
        <div class="label">${esc(t('payments.totalPaid'))}</div>
        <div class="value"><bdi dir="ltr">${esc(UI.money(periodTotal))}</bdi><span class="unit">${esc(t('common.egp'))}</span></div>
        <div class="meta num">${esc(periodRange)}</div>
      </div>
      <div class="pay-split">
        <div class="card pay-sum">
          <div class="label">${esc(t('payments.countLabel'))}</div>
          <div class="value"><bdi dir="ltr">${esc(UI.num(periodRows.length))}</bdi></div>
          ${periodNote ? `<div class="meta">${esc(periodNote)}</div>` : ''}
        </div>
        <div class="card pay-sum">
          <div class="label">${esc(t('payments.avgPayment'))}</div>
          <div class="value"><bdi dir="ltr">${esc(UI.money(periodAvg))}</bdi><span class="unit">${esc(t('common.egp'))}</span></div>
          ${periodNote ? `<div class="meta">${esc(periodNote)}</div>` : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-body">
          <div class="row wrap audit-filters-toggle">
            <button class="btn btn-sm audit-filter-btn" data-action="audit-filters">${esc(t('audit.filters'))}</button>
          </div>
          <div class="row wrap audit-filters">
            <input class="input" data-role="pay-q" aria-label="${esc(t('payments.search'))}" placeholder="${esc(t('payments.search'))}" value="${esc(f.q || '')}" style="max-width:220px">
            <select class="select" data-role="pay-method" aria-label="${esc(t('payments.method'))}" style="max-width:160px">
              <option value="">${esc(t('payments.allMethods'))}</option>
              <option value="cash" ${f.method === 'cash' ? 'selected' : ''}>${esc(t('payments.cash'))}</option>
              <option value="transfer" ${f.method === 'transfer' ? 'selected' : ''}>${esc(t('payments.transfer'))}</option>
            </select>
            <select class="select" data-role="pay-month" aria-label="${esc(t('payments.allMonths'))}" style="max-width:170px">
              <option value="">${esc(t('payments.allMonths'))}</option>
              ${months.map((m) => `<option value="${m}" ${f.month === m ? 'selected' : ''}>${esc(UI.monthYear(m + '-01'))}</option>`).join('')}
            </select>
            <button class="btn btn-primary" data-action="pay-apply">${esc(t('audit.apply'))}</button>
            ${(f.q || f.method || f.month) ? `<button class="btn btn-ghost" data-action="pay-clear">${esc(t('audit.clear'))}</button>` : ''}
            <div class="spacer"></div>
            <span class="small muted">${esc(t('payments.showing').replace('{n}', UI.count(rows.length, 'payments')).replace('{total}', UI.num(all.length)))} · <b>${esc(UI.money(shownTotal))}</b> ${esc(t('common.egp'))}</span>
          </div>
        </div>
        <div class="card-body" style="padding:0">
          ${rows.length ? `<div class="card-body pay-sort-mobile">
          <div class="row wrap" style="gap:8px;align-items:center">
            <span class="small muted">${esc(t('swimmers.sort'))}</span>
            <select class="select" data-role="pay-sort" aria-label="${esc(t('swimmers.sort'))}" style="max-width:190px">
              <option value="date" ${pSort === 'date' ? 'selected' : ''}>${esc(t('common.date'))}</option>
              <option value="swimmer" ${pSort === 'swimmer' ? 'selected' : ''}>${esc(t('payments.swimmer'))}</option>
              <option value="method" ${pSort === 'method' ? 'selected' : ''}>${esc(t('payments.method'))}</option>
              <option value="reference" ${pSort === 'reference' ? 'selected' : ''}>${esc(t('payments.reference'))}</option>
              <option value="amount" ${pSort === 'amount' ? 'selected' : ''}>${esc(t('payments.amount'))}</option>
            </select>
            <button class="btn btn-sm" data-action="sort" data-table="pay" data-key="${esc(pSort)}" aria-label="${esc(t('swimmers.sort'))}">${pDir === 'asc' ? '↑' : '↓'}</button>
          </div>
        </div>
        ${narrow ? `<div class="mobile-list pay-cards">
            ${rows.map((p) => `<div class="pay-card">
              <div class="between">
                <b>${esc(p.swimmers?.full_name || '—')}</b>
                <span class="pay-amount">${esc(UI.money(p.amount))} <span class="small muted">${esc(t('common.egp'))}</span>${rfBadge(p)}</span>
              </div>
              <div class="between small muted" style="margin-top:2px">
                <span>${esc(UI.date(p.paid_on))}</span>
                <span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span>
              </div>
              ${p.reference || p.note ? `<div class="small muted" style="margin-top:4px">${esc(p.reference || p.note)}</div>` : ''}
              <div class="row" style="justify-content:flex-end;gap:6px;margin-top:6px">
                <button class="btn btn-sm" data-action="print-receipt" data-id="${p.id}">${esc(t('payments.receipt'))}</button>
                ${canManage ? `<details class="row-menu"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body">
                  <button class="btn btn-sm btn-ghost" data-action="refund-payment" data-id="${p.id}">${esc(t('refund.action'))}</button>
                  <button class="btn btn-sm btn-ghost" data-action="delete-payment" data-id="${p.id}">${esc(t('common.delete'))}</button>
                  ${rfLine(p)}
                </div></details>` : ''}
              </div>
            </div>`).join('')}
          </div>` : ''}
          ${narrow ? '' : `<table class="table pay-table">
            <thead><tr>
              ${sortTh(t('common.date'), 'date', 'pay', pSort, pDir)}
              ${sortTh(t('payments.swimmer'), 'swimmer', 'pay', pSort, pDir)}
              ${sortTh(t('payments.method'), 'method', 'pay', pSort, pDir)}
              ${sortTh(t('payments.reference'), 'reference', 'pay', pSort, pDir)}
              ${sortTh(t('payments.amount'), 'amount', 'pay', pSort, pDir)}
              <th></th></tr></thead>
            <tbody>${rows.map((p) => `<tr>
              <td class="num">${esc(UI.date(p.paid_on))}</td>
              <td>${esc(p.swimmers?.full_name || '—')}</td>
              <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
              <td class="small muted">${esc(p.reference || p.note || '—')}</td>
              <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}${rfBadge(p)}</td>
              <td style="text-align:end"><div class="row" style="justify-content:flex-end;gap:6px">
                <button class="btn btn-sm" data-action="print-receipt" data-id="${p.id}">${esc(t('payments.receipt'))}</button>
                ${canManage ? `<details class="row-menu"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body"><button class="btn btn-sm btn-ghost" data-action="refund-payment" data-id="${p.id}">${esc(t('refund.action'))}</button><button class="btn btn-sm btn-ghost" data-action="delete-payment" data-id="${p.id}">${esc(t('common.delete'))}</button>${rfLine(p)}</div></details>` : ''}
              </div></td>
            </tr>`).join('')}</tbody></table>`}`
            : `<div class="empty"><h3>${esc(t('payments.noMatch'))}</h3><p class="muted">${esc(t('payments.noMatchHint'))}</p>
               <button class="btn btn-sm" data-action="pay-clear">${esc(t('audit.clear'))}</button></div>`}
        </div>
      </div>`;
  }

  function settings(d) {
    const org = d.org || {};
    const DEFAULT_FIELDS = ['no', 'date', 'swimmer', 'period', 'method', 'amount'];
    const invoiceFields = Array.isArray(org.invoice_fields) && org.invoice_fields.length ? org.invoice_fields.slice() : DEFAULT_FIELDS.slice();
    // the setting stores an IANA name, but a person reads a city
    const zones = ['Africa/Cairo', 'Africa/Riyadh', 'Asia/Dubai', 'Europe/London', 'UTC'];
    const zoneLabel = (z) => ({
      'Africa/Cairo': t('settings.zoneCairo'),
      'Africa/Riyadh': t('settings.zoneRiyadh'),
      'Asia/Dubai': t('settings.zoneDubai'),
      'Europe/London': t('settings.zoneLondon'),
      UTC: t('settings.zoneUtc'),
    }[z] || z);
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both
    const branchActions = (b) => `<div class="row" style="gap:6px">
      <button class="btn btn-sm btn-ghost" data-action="edit-branch" data-id="${b.id}">${esc(t('common.edit'))}</button>
      <button class="btn btn-sm btn-ghost" data-action="archive" data-kind="branch" data-id="${b.id}" data-active="${b.is_active === false ? 'false' : 'true'}">${esc(b.is_active === false ? t('common.restore') : t('common.archive'))}</button>
    </div>`;
    const branchStatus = (b) => (b.is_active === false
      ? `<span class="badge badge-absent">${esc(t('common.archived'))}</span>`
      : `<span class="badge badge-present">${esc(t('team.active'))}</span>`);
    const branchTable = `<table class="table">
      <thead><tr><th>${esc(t('common.name'))}</th><th>${esc(t('groups.branchAddress'))}</th><th>${esc(t('settings.status'))}</th><th></th></tr></thead>
      <tbody>${(d.branches || []).map((b) => `<tr>
        <td>${esc(b.name)}${b.phone ? `<div class="small muted num">${esc(b.phone)}</div>` : ''}</td>
        <td class="small muted">${esc(b.address || '—')}</td>
        <td>${branchStatus(b)}</td>
        <td style="text-align:end">${branchActions(b)}</td>
      </tr>`).join('')}</tbody></table>`;
    const branchCards = `<div class="stack" style="padding:14px">${(d.branches || []).map((b) => `<div class="card card-pad stack" style="gap:8px">
      <div class="between"><b>${esc(b.name)}</b>${branchStatus(b)}</div>
      ${b.phone ? `<div class="small muted num">${esc(b.phone)}</div>` : ''}
      <div class="small muted">${esc(b.address || '—')}</div>
      ${branchActions(b)}
    </div>`).join('')}</div>`;
    return `
      <div class="section-title"><h1>${esc(t('settings.title'))}</h1><span class="muted">${esc(t('settings.subtitle'))}</span></div>
      <div class="card">
        <div class="card-head"><h2>${esc(t('settings.org'))}</h2></div>
        <div class="card-body stack">
          <div class="settings-row">
            <div class="logo-box">
              ${org.logo_url ? `<img src="${esc(org.logo_url)}" alt="">` : `<span>${esc(UI.initials(org.name || 'AQ'))}</span>`}
            </div>
            <div class="stack" style="flex:1;min-width:0">
              <label class="small muted">${esc(t('settings.logo'))}</label>
              <div class="row">
                <button class="btn" type="button" data-action="pick-logo">${esc(t('settings.chooseLogo'))}</button>
                <span class="small muted" data-role="logo-name">${esc(t('settings.noLogo'))}</span>
              </div>
              <input type="file" hidden accept="image/png,image/jpeg,image/svg+xml,image/webp" data-role="org-logo">
              <p class="field-help">${esc(t('settings.logoHint'))}</p>
            </div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('settings.name'))}</label>
              <input class="input" name="name" aria-label="${esc(t('settings.name'))}" value="${esc(org.name || '')}"></div>
            <div class="field"><label>${esc(t('settings.slug'))}</label>
              <input class="input" name="slug" aria-label="${esc(t('settings.slug'))}" value="${esc(org.slug || '')}" dir="ltr">
              <p class="field-help">${esc(t('settings.slugHint'))}</p></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('settings.locale'))}</label>
              <select class="select" name="locale">
                <option value="ar" ${org.locale === 'ar' ? 'selected' : ''}>العربية</option>
                <option value="en" ${org.locale === 'en' ? 'selected' : ''}>English</option>
              </select></div>
            <div class="field"><label>${esc(t('settings.timezone'))}</label>
              <select class="select" name="timezone">
                ${zones.map((z) => `<option value="${z}" ${org.timezone === z ? 'selected' : ''}>${esc(zoneLabel(z))}</option>`).join('')}
              </select></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('settings.sessionMinutes'))}</label>
              <input class="input" type="number" name="session_minutes" min="15" max="180" step="5" dir="ltr" value="${esc(String(org.session_minutes || 45))}">
              <p class="field-help">${esc(t('settings.sessionMinutesHint'))}</p></div>
            <div class="field"><label>${esc(t('settings.invoiceNote'))}</label>
              <input class="input" name="invoice_note" maxlength="200" value="${esc(org.invoice_note || '')}" placeholder="${esc(t('settings.invoiceNoteHint'))}"></div>
            <div class="field"><label>${esc(t('settings.invoiceNoteEn'))}</label>
              <input class="input" name="invoice_note_en" maxlength="200" dir="ltr" value="${esc(org.invoice_note_en || '')}" placeholder="${esc(t('settings.invoiceNoteEnHint'))}"></div>
          </div>
          <div class="field">
            <label>${esc(t('settings.invoiceFields'))}</label>
            <p class="field-help">${esc(t('settings.invoiceFieldsHint'))}</p>
            <div class="stack" style="gap:6px">
              ${invoiceFields.map((f, i) => `<div class="between" style="gap:8px;border:1px solid var(--line);border-radius:10px;padding:6px 10px">
                <span class="row" style="gap:8px">
                  <input type="checkbox" data-invoice-field="${f}" ${org.invoice_fields && org.invoice_fields.includes(f) ? 'checked' : ''}>
                  <span>${esc(t('invoice.field.' + f))}</span>
                </span>
                <span class="row" style="gap:4px">
                  <button class="btn btn-sm btn-ghost invoice-field-move" data-action="invoice-field-move" data-field="${f}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>^</button>
                  <button class="btn btn-sm btn-ghost invoice-field-move" data-action="invoice-field-move" data-field="${f}" data-dir="1" ${i === invoiceFields.length - 1 ? 'disabled' : ''}>v</button>
                </span>
              </div>`).join('')}
            </div>
            <button class="btn btn-sm btn-primary" data-action="save-invoice-fields" style="margin-top:8px">${esc(t('common.save'))}</button>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('settings.invoicePrefix'))}</label>
              <input class="input" name="invoice_prefix" maxlength="14" dir="ltr" value="${esc(org.invoice_prefix || 'INV-')}">
              <p class="field-help">${esc(t('settings.invoicePrefixHint'))}</p></div>
            <div class="field"><label>${esc(t('settings.invoiceNext'))}</label>
              <input class="input" type="number" name="invoice_next_no" min="1" max="999999" dir="ltr" value="${esc(String(org.invoice_next_no || 1))}"></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('settings.taxRate'))}</label>
              <input class="input" type="number" name="tax_rate" min="0" max="50" step="0.5" dir="ltr" value="${esc(String(org.tax_rate === null || org.tax_rate === undefined ? 0 : org.tax_rate))}">
              <p class="field-help">${esc(t('settings.taxRateHint'))}</p></div>
            <div class="field"><label>${esc(t('settings.taxLabel'))}</label>
              <input class="input" name="tax_label" maxlength="24" value="${esc(org.tax_label || '')}" placeholder="VAT"></div>
          </div>
          <div class="card" style="margin-top:14px">
            <div class="card-head"><h2>${esc(t('settings.security'))}</h2></div>
            <div class="card-body stack">
              <div class="form-row">
                <div class="field"><label>${esc(t('settings.newPassword'))}</label>
                  <input class="input" type="password" name="new_password" autocomplete="new-password" minlength="8" dir="ltr"></div>
                <div class="field"><label>${esc(t('settings.newPassword2'))}</label>
                  <input class="input" type="password" name="new_password2" autocomplete="new-password" minlength="8" dir="ltr"></div>
              </div>
              <div class="row" style="justify-content:flex-end">
                <button class="btn btn-primary" data-action="change-password">${esc(t('settings.changePassword'))}</button>
              </div>
            </div>
          </div>
          <p class="field-help" style="margin-top:10px">${esc(t('settings.dataRegion'))}</p>
          <div class="row" style="justify-content:flex-end">
            <button class="btn btn-primary" data-action="save-settings">${esc(t('common.save'))}</button>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h2>${esc(t('settings.branches'))}</h2><div class="spacer"></div>
          <button class="btn btn-sm" data-action="new-branch">+ ${esc(t('groups.newBranch'))}</button></div>
        <div class="card-body" style="padding:0">
          ${(d.branches || []).length ? (narrow ? branchCards : branchTable) : `<div class="empty"><h3>${esc(t('common.empty'))}</h3><p class="muted">${esc(t('groups.noBranches'))}</p>
            <button class="btn btn-sm" data-action="new-branch">${esc(t('groups.newBranch'))}</button></div>`}
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h2>${esc(t('settings.hours'))}</h2><div class="spacer"></div>
          <span class="small muted">${esc(t('settings.hoursHint'))}</span></div>
        <div class="card-body stack">
          ${(d.branches || []).map((b) => {
            const mine = (d.hours || []).filter((h) => h.branch_id === b.id);
            const day = (w) => mine.find((h) => Number(h.weekday) === w);
            return `<div class="hours-card stack" style="gap:8px;border:1px solid var(--line);border-radius:14px;padding:12px">
              <div class="between"><b>${esc(b.name)}</b>
                <span class="row" style="gap:6px">
                  <button class="btn btn-sm btn-ghost" data-action="delete-branch" data-id="${b.id}" data-name="${esc(b.name)}">${esc(t('common.delete'))}</button>
                  <button class="btn btn-sm btn-primary" data-action="save-hours" data-id="${b.id}">${esc(t('common.save'))}</button>
                </span></div>
              ${[6, 0, 1, 2, 3, 4, 5].map((w) => {
                const row = day(w);
                return `<div class="hours-row" data-day="${w}">
                  <span class="hours-day small">${esc(t('days.' + w))}</span>
                  <input class="input" type="time" name="open" value="${row ? String(row.opens_at).slice(0, 5) : ''}">
                  <span class="hours-arrow muted small">→</span>
                  <input class="input" type="time" name="close" value="${row ? String(row.closes_at).slice(0, 5) : ''}">
                </div>`;
              }).join('')}
            </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('settings.permissions'))}</h2><div class="spacer"></div>
          <span class="small muted">${esc(t('settings.permissionsHint'))}</span></div>
        <div class="card-body" style="padding:0">
          <table class="table">
            <thead><tr><th>${esc(t('settings.capability'))}</th>
              ${['owner', 'manager', 'coach'].map((r) => `<th class="num">${esc(t('roles.' + r))}</th>`).join('')}</tr></thead>
            <tbody>${['attendance', 'swimmers', 'subscriptions', 'payments_delete', 'reports', 'team', 'settings', 'messages'].map((cap) => `<tr>
              <td>${esc(t('cap.' + cap))}</td>
              ${['owner', 'manager', 'coach'].map((role) => {
                const row = (d.perms || []).find((x) => x.role === role && x.capability === cap);
                const on = row ? row.allowed : (role === 'owner');
                return `<td class="num">${role === 'owner'
                  ? `<span class="badge badge-present">${esc(t('common.yes'))}</span>`
                  : `<button class="btn btn-sm ${on ? 'btn-primary' : 'btn-ghost'}" data-action="toggle-permission" data-role="${role}" data-capability="${cap}" data-allowed="${on ? 'true' : 'false'}">${esc(on ? t('common.yes') : t('common.no'))}</button>`}</td>`;
              }).join('')}
            </tr>`).join('')}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('settings.account'))}</h2></div>
        <div class="card-body stack">
          <div class="between"><span class="muted">${esc(t('settings.yourRole'))}</span><span>${esc(API.roles().map((r) => t('roles.' + r)).join(' · '))}</span></div>
          <div class="between"><span class="muted">${esc(t('settings.plan'))}</span><span>${esc(t('settings.planValue'))}</span></div>
        </div>
      </div>
      ${API.roles().includes('owner') ? `<div class="card" style="margin-top:14px">
        <div class="card-head"><h2>${esc(t('settings.dangerZone'))}</h2></div>
        <div class="card-body stack">
          <p class="field-help">${esc(t('settings.retentionHint'))}</p>
          <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap">
            <button class="btn btn-sm" data-action="export-org">${esc(t('settings.exportOrg'))}</button>
            <button class="btn btn-sm btn-danger" data-action="delete-org">${esc(t('settings.deleteOrg'))}</button>
          </div>
        </div>
      </div>` : ''}`;
  }

  function invitesBlock(d) {
    const rows = d.invites || [];
    if (!rows.length) {
      return `<div class="card"><div class="card-head"><h2>${esc(t('team.pendingInvites'))}</h2></div>
        <div class="card-body"><div class="empty" style="padding:8px"><h3>${esc(t('team.noInvites'))}</h3>
        <p class="muted">${esc(t('team.noInvitesHint'))}</p></div></div></div>`;
    }
    return `<div class="card"><div class="card-head"><h2>${esc(t('team.pendingInvites'))}</h2>
      <div class="spacer"></div><span class="muted small">${esc(t('team.inviteHint'))}</span></div>
      <div class="card-body" style="padding:0"><table class="table">
        <thead><tr><th>${esc(t('common.email'))}</th><th>${esc(t('team.role'))}</th><th>${esc(t('audit.when'))}</th><th></th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td class="small" dir="ltr">${esc(r.email)}</td>
          <td class="small">${esc(t('roles.' + r.role) || r.role)}</td>
          <td class="small muted">${esc(UI.date(r.created_at))}</td>
          <td style="text-align:end"><div class="row" style="justify-content:flex-end;gap:6px">
            <button class="btn btn-sm" data-action="resend-invite" data-id="${r.id}" data-email="${esc(r.email)}" data-role="${esc(r.role)}">${esc(t('team.resend'))}</button>
            <button class="btn btn-sm btn-ghost" data-action="cancel-invite" data-id="${r.id}">${esc(t('common.cancel'))}</button>
          </div></td>
        </tr>`).join('')}</tbody></table></div></div>`;
  }

  function team(d) {
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both

    const { members } = d;
    const canManage = API.canManage();
    const me = API.state.session?.user?.id;
    const staffRoles = ['owner', 'manager', 'coach'];
    const staff = members.filter((m) => staffRoles.includes(m.role));
    const parents = members.filter((m) => m.role === 'parent');
    const tab = API.state.teamTab === 'parents' ? 'parents' : 'staff';
    const rows = tab === 'parents' ? parents : staff;
    // a parent row says who they are here for; that is the thing the team screen was missing
    const kidsOf = (m) => (d.swimmers || [])
      .filter((s) => (s.guardianList || []).some((g) => g.id === m.id || g.user_id === m.user_id))
      .map((s) => s.full_name);
    const emptyBlock = (kind) => `<div class="empty">
      <h3>${esc(t('common.empty'))}</h3>
      <p class="muted">${esc(t(kind === 'parents' ? 'team.emptyParentsHint' : 'team.emptyStaffHint'))}</p>
      ${canManage ? `<button class="btn btn-sm btn-primary" data-action="invite-member">+ ${esc(t('team.invite'))}</button>` : ''}
    </div>`;
    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('team.title'))}</h1><span class="muted">${esc(t('team.subtitle'))}</span></div>
        ${canManage ? `<button class="btn btn-primary" data-action="invite-member">+ ${esc(t('team.invite'))}</button>` : ''}
      </div>
      <div class="between wrap" style="margin-bottom:12px;gap:10px">
        <div class="seg" role="tablist" style="margin:0">
          <button class="seg-btn ${tab === 'staff' ? 'on' : ''}" data-action="team-tab" data-tab="staff">${esc(t('team.filterStaff'))} · ${esc(UI.num(staff.length))}</button>
          <button class="seg-btn ${tab === 'parents' ? 'on' : ''}" data-action="team-tab" data-tab="parents">${esc(t('team.filterParents'))} · ${esc(UI.num(parents.length))}</button>
        </div>
        <p class="small muted" style="margin:0">${esc(t(tab === 'staff' ? 'team.staffHint' : 'team.parentsHint'))}</p>
      </div>
      <div class="card">
        <div class="card-body" style="padding:0">
          ${narrow ? '' : `<table class="table inv-table-only">
            <thead><tr><th>${esc(t('common.name'))}</th><th>${esc(t('team.role'))}</th><th>${esc(t('common.status'))}</th><th class="num"></th></tr></thead>
            <tbody>${rows.length ? rows.map((m) => `<tr>
              <td><div class="row"><div class="avatar">${esc(UI.initials(m.full_name || '?'))}</div>
                <div>${esc(m.full_name || '—')} ${m.user_id === me ? `<span class="small muted">(${esc(t('team.you'))})</span>` : ''}
                  ${m.role === 'parent' ? `<div class="small muted">${(() => {
                    const kids = kidsOf(m);
                    return kids.length ? `${esc(t('team.children'))}: ${esc(kids.join(' · '))}` : esc(t('team.noChildren'));
                  })()}</div>` : ''}</div></div></td>
              <td>${canManage && m.user_id !== me ? `<select class="select role-select" data-action="member-role" data-id="${m.id}" data-name="${esc(m.full_name || '')}" data-prev="${esc(m.role)}" aria-label="${esc(t('team.changeRole'))}">
                  ${['owner', 'manager', 'coach', 'parent'].map((r) => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${esc(t('roles.' + r))}</option>`).join('')}
                </select>` : `<span class="badge badge-violet pill-role">${esc(t('roles.' + m.role))}</span>`}</td>
              <td>${m.is_active ? `<span class="badge badge-present">${esc(t('team.active'))}</span>` : `<span class="badge badge-neutral">${esc(t('team.inactive'))}</span>`}</td>
              <td style="text-align:end">${canManage ? `<details class="row-menu"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body">
                ${(d.contacts || {})[m.id] ? `<button class="btn btn-sm btn-ghost" data-action="reset-member-pw" data-email="${esc(d.contacts[m.id])}" data-name="${esc(m.full_name || '')}">${esc(t('team.resetPassword'))}</button>` : ''}
                ${m.user_id === me ? '' : `<button class="btn btn-sm btn-ghost ${m.is_active ? 'btn-danger' : ''}" data-action="toggle-member" data-id="${m.id}" data-active="${m.is_active ? 'true' : 'false'}">${esc(m.is_active ? t('team.deactivate') : t('team.reactivate'))}</button>`}
              </div></details>` : ''}</td>
            </tr>`).join('') : `<tr><td colspan="4">${emptyBlock(tab)}</td></tr>`}</tbody>
          </table>`}
          ${narrow ? `<div class="inv-cards">${rows.length ? rows.map((m) => `<div class="inv-card">
            <div class="between">
              <span class="row" style="gap:8px"><span class="avatar">${esc(UI.initials(m.full_name || '?'))}</span>
                <b>${esc(m.full_name || '—')}</b>${m.user_id === me ? `<span class="small muted">(${esc(t('team.you'))})</span>` : ''}</span>
              ${canManage && m.user_id !== me ? `<select class="select role-select" data-action="member-role" data-id="${m.id}" data-name="${esc(m.full_name || '')}" data-prev="${esc(m.role)}" aria-label="${esc(t('team.changeRole'))}">
                ${['owner', 'manager', 'coach', 'parent'].map((r) => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${esc(t('roles.' + r))}</option>`).join('')}
              </select>` : `<span class="badge badge-violet pill-role">${esc(t('roles.' + m.role))}</span>`}
            </div>
            ${m.role === 'parent' ? `<div class="small muted">${(() => {
              const kids = kidsOf(m);
              return kids.length ? `${esc(t('team.children'))}: ${esc(kids.join(' · '))}` : esc(t('team.noChildren'));
            })()}</div>` : ''}
            <div class="between">
              <span>${m.is_active ? `<span class="badge badge-present">${esc(t('team.active'))}</span>` : `<span class="badge badge-neutral">${esc(t('team.inactive'))}</span>`}</span>
              <span class="row" style="gap:6px">
                ${canManage ? `<details class="row-menu"><summary aria-label="${esc(t('common.more'))}">⋯</summary><div class="row-menu-body">
                  ${(d.contacts || {})[m.id] ? `<button class="btn btn-sm btn-ghost" data-action="reset-member-pw" data-email="${esc(d.contacts[m.id])}" data-name="${esc(m.full_name || '')}">${esc(t('team.resetPassword'))}</button>` : ''}
                  ${m.user_id === me ? '' : `<button class="btn btn-sm btn-ghost ${m.is_active ? 'btn-danger' : ''}" data-action="toggle-member" data-id="${m.id}" data-active="${m.is_active ? 'true' : 'false'}">${esc(m.is_active ? t('team.deactivate') : t('team.reactivate'))}</button>`}
                </div></details>` : ''}
              </span>
            </div>
          </div>`).join('') : emptyBlock(tab)}</div>` : ''}
        </div>
      </div>`;
  }

  function portal(d) {
    const { swimmers, attendance, payments, invoices, messages } = d;
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both
    if (!swimmers.length) {
      return `<div class="section-title"><h1>${esc(t('portal.title'))}</h1></div>
        <div class="card"><div class="empty"><h3>${esc(t('portal.noChildren'))}</h3><p class="muted">${esc(t('portal.noChildrenHint'))}</p></div></div>`;
    }
    const today = UI.localISO();
    const nameOf = (id) => (swimmers.find((s) => s.id === id) || {}).full_name || '';
    // the last seven days, each line naming its own day; a later correction is not a notice
    const weekAgo = (() => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() - 6); return UI.localISO(d); })();
    const absentRecent = (attendance || [])
      .filter((a) => a.status === 'absent' && a.session_date >= weekAgo && a.session_date <= today)
      .sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)))
      .slice(0, 6);
    const lastAbsence = (swimmerId) => {
      const rows = (attendance || []).filter((a) => a.status === 'absent' && a.swimmer_id === swimmerId)
        .sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)));
      return rows[0]?.session_date || null;
    };
    // the week's absences; if the week is clean, the latest one still shows, with its own date
    const noticeRows = absentRecent.length ? absentRecent
      : swimmers.map((s) => ({ swimmer_id: s.id, session_date: lastAbsence(s.id) }))
        .filter((r) => r.session_date)
        .sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)))
        .slice(0, 6);
    const invoiceRows = (invoices || []).filter((p) => swimmers.some((s) => s.id === p.swimmer_id));
    const states = d.states || [];
    const myMsgs = messages || [];
    const invoiceTable = `<table class="table invoice-table inv-table-only">
      <thead><tr><th>${esc(t('portal.invoiceNo'))}</th><th>${esc(t('common.date'))}</th><th>${esc(t('payments.swimmer'))}</th><th>${esc(t('payments.amount'))}</th><th>${esc(t('payments.method'))}</th><th></th></tr></thead>
      <tbody>${invoiceRows.map((p) => `<tr>
        <td class="mono">${esc(p.invoice_no || '—')}</td>
        <td class="num">${esc(UI.dmy(p.paid_on))}</td>
        <td>${esc(p.swimmers?.full_name || nameOf(p.swimmer_id))}</td>
        <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
        <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
        <td style="text-align:end"><div class="row" style="justify-content:flex-end;gap:6px">
          <button class="btn btn-sm" data-action="open-invoice" data-id="${p.id}">${esc(t('portal.openInvoice'))}</button>
          <button class="btn btn-sm btn-ghost" data-action="invoice-pdf" data-id="${p.id}">${esc(t('portal.downloadPdf'))}</button>
        </div></td>
      </tr>`).join('')}</tbody></table>`;
    const invoiceCards = `<div class="inv-cards">${invoiceRows.map((p) => `<div class="inv-card">
        <div class="between">
          <span class="mono inv-no">${esc(p.invoice_no || '—')}</span>
          <span class="num small muted">${esc(UI.dmy(p.paid_on))}</span>
        </div>
        <div class="between">
          <span>${esc(p.swimmers?.full_name || nameOf(p.swimmer_id))}</span>
          <span class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</span>
        </div>
        <div class="between small muted">
          <span>${esc(t('payments.method'))}: ${esc(t('payments.' + p.method))}</span>
          <span>${(p.subscriptions || p.subscription) ? esc(t('portal.periodFrom')) + ' ' + esc(UI.dmy((p.subscriptions || p.subscription).starts_on)) : ''}</span>
        </div>
        <div class="row" style="gap:6px">
          <button class="btn inv-open" data-action="open-invoice" data-id="${p.id}">${esc(t('payments.receipt'))}</button>
          <button class="btn btn-ghost" data-action="invoice-pdf" data-id="${p.id}">${esc(t('portal.downloadPdf'))}</button>
        </div>
      </div>`).join('')}</div>`;
    const invoicesBlock = invoiceRows.length
      ? (narrow ? invoiceCards : invoiceTable)
      : `<div class="empty"><h3>${esc(t('portal.noInvoices'))}</h3></div>`;
    return `
      <div class="section-title"><h1>${esc(t('portal.title'))}</h1><span class="muted">${esc(t('portal.subtitle'))}</span></div>

      ${noticeRows.length ? `<div class="card notice-card">
        ${absentRecent.length ? '' : `<div class="small muted">${esc(t('portal.lastAbsence'))}</div>`}
        ${noticeRows.map((a) => `<div class="notice-row">
          <span class="notice-dot"></span>
          <div><b>${esc(nameOf(a.swimmer_id))}</b> — ${esc(t('portal.absenceNotice'))} <span class="num">${esc(UI.date(a.session_date))}</span></div>
        </div>`).join('')}
      </div>` : ''}

      ${(() => {
        // informational only: the academy calls the family, the portal never asks for money
        const notes = swimmers.map((s) => {
          const st = subStateOf(states, s.id);
          if (!st) return null;
          if (st.status === 'paused' && st.frozen_until) return { name: s.full_name, text: t('sub.noticeFrozen', { date: UI.dmy(st.frozen_until) }) };
          if (st.exhausted) return { name: s.full_name, text: t('sub.noticeExhausted') };
          if (st.status === 'expired' || (st.ends_on_effective && st.ends_on_effective < UI.localISO())) {
            return { name: s.full_name, text: t('sub.noticeExpired', { date: UI.dmy(st.ends_on_effective || st.ends_on) }) };
          }
          return null;
        }).filter(Boolean);
        if (!notes.length) return '';
        return `<div class="card notice-card">
          ${notes.map((n) => `<div class="notice-row"><span class="notice-dot"></span>
            <div><b>${esc(n.name)}</b> — ${esc(n.text)}</div></div>`).join('')}
        </div>`;
      })()}

      ${swimmers.map((s) => {
        const left = s.subscription ? s.subscription.sessions_total - s.subscription.sessions_used : null;
        const st = subStateOf(states, s.id);
        const myAtt = attendance.filter((a) => a.swimmer_id === s.id);
        const myPay = payments.filter((p) => p.swimmer_id === s.id);
        return `<div class="card">
          <div class="card-head">
            <div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
              <div><h2>${esc(s.full_name)}</h2><div class="small muted">${s.groups.map((g) => esc(g.name)).join(' · ') || '—'}</div></div></div>
            <div class="spacer"></div>
            <button class="btn btn-sm" data-action="go-passport" data-id="${s.id}">${esc(t('passport.title'))}</button>
            <span class="badge ${left === 0 ? 'badge-excused' : 'badge-present'}">${left === null ? esc(t('swimmers.noSub')) : left === 0 ? esc(t('common.noSessionsLeft')) : `${esc(UI.num(left))} ${esc(t('common.of'))} ${esc(UI.num(s.subscription.sessions_total))}`}</span>
            <span class="small muted">${esc(subStatusLine(st, s.subscription))}</span>
          </div>
          <div class="grid grid-3 portal-cols" style="padding:20px">
            <div class="stack">
              <h3>${esc(t('portal.schedule'))}</h3>
              ${s.groups.map((g) => {
                const slots = (g.group_sessions || []).slice().sort((a, b) => a.day_of_week - b.day_of_week || a.starts_at.localeCompare(b.starts_at));
                const when = slots.map((x) => `${esc(t('groups.daysShort')[x.day_of_week])} ${esc(UI.time(x.starts_at))}`).join(' · ');
                return `<div class="between small"><span>${esc(g.name)}</span><span class="mono">${when || esc(t('groups.noSchedule'))}</span></div>`;
              }).join('') || `<span class="muted small">—</span>`}
            </div>
            <div class="stack portal-col">
              <h3>${esc(t('portal.attendance'))}</h3>
              <div class="small muted">${esc(t('portal.lastAbsence'))}: ${lastAbsence(s.id) ? `<span class="num">${esc(UI.date(lastAbsence(s.id)))}</span>` : esc(t('portal.noAbsence'))}</div>
              ${myAtt.length ? myAtt.slice(0, 6).map((a) => `<div class="between small portal-line"><span class="num">${esc(UI.date(a.session_date))}</span>${UI.badgeFor(a.status)}</div>`).join('') : `<span class="muted small">—</span>`}
            </div>
            <div class="stack portal-col">
              <h3>${esc(t('portal.paid'))}${myPay.length ? ` · ${esc(UI.money(myPay.reduce((n, p) => n + Number(p.amount), 0)))} ${esc(t('common.egp'))}` : ''}</h3>
              ${myPay.length ? myPay.slice(0, 4).map((p) => `<div class="between small"><span class="num">${esc(UI.date(p.paid_on))}</span><span><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))} · ${esc(t('payments.' + p.method))}</span></div>`).join('')
                + `<button class="btn btn-sm btn-ghost" data-action="open-invoice" data-id="${myPay[0].id}">${esc(t('payments.receipt'))}</button>`
                + `<span class="small muted">${esc(UI.count(myPay.length, 'payments'))}</span>` : `<span class="muted small">${esc(t('portal.noPayments'))}</span>`}
            </div>
          </div>
        </div>`;
      }).join('')}

      <div class="card" id="portal-invoices">
        <div class="card-head"><h2>${esc(t('portal.invoices'))}</h2><div class="spacer"></div>
          <span class="small muted">${esc(t('portal.pdfHint'))}</span>
          <span class="badge badge-neutral">${esc(UI.count(invoiceRows.length, 'payments'))}</span></div>
        <div class="card-body" style="padding:0">
          ${invoicesBlock}
        </div>
      </div>

      <div class="card" id="portal-messages">
        <div class="card-head"><h2>${esc(t('portal.messages'))}</h2><div class="spacer"></div>
          <button class="btn btn-sm btn-primary" data-action="new-message">${esc(t('portal.newMessage'))}</button></div>
        <div class="card-body stack">
          ${myMsgs.length ? myMsgs.map((m) => `<div class="msg">
            <div class="between wrap">
              <b>${esc(m.subject)}</b>
              <span class="small muted num">${esc(UI.dmy(UI.localISO(new Date(m.created_at))))}</span>
            </div>
            ${m.swimmer_id ? `<div class="small muted">${esc(t('portal.aboutChild'))}: ${esc(nameOf(m.swimmer_id))}</div>` : ''}
            <p class="msg-body">${esc(m.body)}</p>
            ${m.reply_body ? `<div class="msg-reply"><div class="small muted">${esc(t('portal.academyReply'))}${m.replied_at ? ` · <span class="num">${esc(UI.date(String(m.replied_at).slice(0, 10)))}</span>` : ''}</div><p class="msg-body">${esc(m.reply_body)}</p></div>`
              : `<div class="row"><span class="badge badge-excused">${esc(t('portal.awaitingReply'))}</span></div>`}
          </div>`).join('') : `<div class="empty"><h3>${esc(t('portal.noMessages'))}</h3><p class="muted">${esc(t('portal.noMessagesHint'))}</p></div>`}
        </div>
      </div>`;
  }

  function inbox(d) {
    const { messages } = d;
    const rows = messages || [];
    const f = d.inboxFilter || { q: '', status: '' };
    const tab = d.inboxTab === 'notices' ? 'notices' : 'messages';
    const q = String(f.q || '').trim().toLowerCase();
    const nameOf = (m) => (m.org_members && m.org_members.full_name) || '';
    const waiting = rows.filter((m) => !m.reply_body);
    const shown = rows
      .filter((m) => (f.status === 'waiting' ? !m.reply_body : f.status === 'replied' ? !!m.reply_body : true))
      .filter((m) => !q || [m.subject, m.body, nameOf(m), m.swimmers?.full_name].join(' ').toLowerCase().includes(q));
    return `
      <div class="section-title"><h1>${esc(t('inbox.title'))}</h1><span class="muted">${esc(t('inbox.subtitle'))}</span></div>
      <div class="seg" role="tablist" style="margin:0 0 4px">
        <button class="seg-btn ${tab === 'messages' ? 'on' : ''}" data-action="inbox-tab" data-tab="messages">${esc(t('inbox.box'))} · ${esc(UI.num(rows.length))}</button>
        <button class="seg-btn ${tab === 'notices' ? 'on' : ''}" data-action="inbox-tab" data-tab="notices">${esc(t('inbox.notices'))}${(d.notices || []).length ? ` · ${esc(UI.num(d.notices.length))}` : ''}</button>
      </div>
      ${(d.notices || []).length && tab === 'notices' ? `<div class="card">
        <div class="card-head"><h2>${esc(t('inbox.notices'))}</h2><div class="spacer"></div>
          <span class="badge badge-neutral">${esc(UI.count(d.notices.length, 'messages'))}</span></div>
        <div class="card-body stack" style="gap:8px">
          <p class="muted small" style="margin:0">${esc(t('inbox.noticesHint'))}</p>
          ${d.notices.map((n) => `<button type="button" class="notice-row notice-${esc(n.kind)}" ${n.swimmer_id ? `data-action="open-swimmer" data-id="${n.swimmer_id}"` : 'disabled'}>
            <span class="notice-dot" aria-hidden="true"></span>
            <span class="notice-text">${esc(n.swimmer_name ? t('notice.line.' + n.kind, { name: n.swimmer_name, date: UI.date(n.ref_date) }) : n.text)}</span>
            <span class="small muted num">${esc(UI.date(UI.localISO(new Date(n.at))))}</span>
          </button>`).join('')}
        </div>
      </div>` : ''}
      <div class="card" ${tab === 'notices' && (d.notices || []).length ? 'hidden' : ''}>
        <div class="card-head"><h2>${esc(t('inbox.box'))}</h2><div class="spacer"></div>
          ${waiting.length ? `<span class="badge badge-excused">${esc(t('inbox.waitingCount', { n: UI.count(waiting.length, 'messages') }))}</span>` : `<span class="badge badge-present">${esc(t('inbox.allAnswered'))}</span>`}
          <span class="badge badge-neutral">${esc(UI.count(rows.length, 'messages'))}</span></div>
        <div class="card-body stack">
          <div class="row wrap" style="gap:8px">
            <input class="input" data-role="inbox-q" value="${esc(f.q || '')}" placeholder="${esc(t('inbox.search'))}" aria-label="${esc(t('inbox.search'))}" style="max-width:260px">
            <button class="btn btn-primary" data-action="inbox-apply">${esc(t('inbox.apply'))}</button>
            <div class="seg" role="tablist" style="margin:0">
              <button class="seg-btn ${!f.status ? 'on' : ''}" data-action="inbox-status" data-status="">${esc(t('common.all'))}</button>
              <button class="seg-btn ${f.status === 'waiting' ? 'on' : ''}" data-action="inbox-status" data-status="waiting">${esc(t('portal.awaitingReply'))}</button>
              <button class="seg-btn ${f.status === 'replied' ? 'on' : ''}" data-action="inbox-status" data-status="replied">${esc(t('portal.replied'))}</button>
            </div>
            ${(f.q || f.status) ? `<button class="btn btn-ghost" data-action="inbox-clear">${esc(t('common.clearFilters'))}</button>` : ''}
          </div>
          ${shown.length ? shown.map((m) => `<div class="msg">
            <div class="between wrap">
              <b>${esc(m.subject)}</b>
              <span class="row" style="gap:8px">
                ${m.kind && m.kind !== 'question' ? `<span class="badge badge-absent">${esc(t('complaint.' + m.kind))}</span>` : ''}
                ${m.status === 'replied' ? `<span class="badge badge-present">${esc(t('portal.replied'))}</span>` : `<span class="badge badge-excused">${esc(t('portal.awaitingReply'))}</span>`}
                <span class="small muted num">${esc(UI.date(UI.localISO(new Date(m.created_at))))}</span>
              </span>
            </div>
            <div class="small muted">${esc(t('inbox.from'))}: ${esc(nameOf(m) || '—')}${m.swimmers?.full_name ? ` · ${esc(t('inbox.about'))}: ${esc(m.swimmers.full_name)}` : ''}</div>
            <p class="msg-body">${esc(m.body)}</p>
            ${m.reply_body ? `<div class="msg-reply"><div class="small muted">${esc(t('portal.academyReply'))}${m.replied_at ? ` · <span class="num">${esc(UI.date(String(m.replied_at).slice(0, 10)))}</span>` : ''}</div><p class="msg-body">${esc(m.reply_body)}</p></div>` : ''}
            <div class="row msg-foot">
              ${API.can('messages') ? `<button class="btn btn-sm ${m.reply_body ? '' : 'btn-primary'}" data-action="reply-message" data-id="${m.id}">${esc(m.reply_body ? t('inbox.editReply') : t('inbox.reply'))}</button>` : ''}
            </div>
          </div>`).join('') : `<div class="empty"><h3>${esc(t('inbox.empty'))}</h3><p class="muted">${esc(t('inbox.emptyHint'))}</p></div>`}
        </div>
      </div>
`;
  }

  function auditValue(v, key) {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'object') return JSON.stringify(v);
    let s = String(v);
    if (key === 'amount' || key === 'price') return `${UI.money(Number(s))} ${I18n.t('common.egp')}`;
    if (/^\d{4}-\d{2}-\d{2}([T ]|$)/.test(s)) return UI.date(s.slice(0, 10));
    // an identifier is not a fact a person reads: eight characters tell rows apart
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return s.slice(0, 8) + '…';
    const label = I18n.get('audit.val.' + s);
    if (typeof label === 'string' && label) s = label;
    return s.length > 40 ? s.slice(0, 40) + '…' : s;
  }

  // one readable line per event: what changed, in the product's own words
  function auditLine(row, detail, swimmerNames, opts) {
    const b = (detail && detail.before) || {};
    const a = (detail && detail.after) || {};
    const pick = (k) => (a[k] !== undefined && a[k] !== null && a[k] !== '' ? a[k] : b[k]);
    const who = (id) => (id && swimmerNames[id]) || null;
    const act = I18n.get('audit.act.' + row.action) || row.action;
    const ent = I18n.get('audit.ent.' + row.entity) || row.entity;
    let subject = null;
    if (row.entity === 'swimmers') subject = pick('full_name');
    else if (['attendance', 'group_members', 'group_sessions', 'payments', 'subscriptions', 'swim_marks', 'skill_ratings', 'session_logs'].includes(row.entity)) subject = who(pick('swimmer_id'));
    else subject = pick('name') || pick('full_name') || pick('email') || null;
    const one = I18n.get('audit.one.' + row.entity) || ent;
    const bits = [];
    if (opts && opts.verb) bits.push(`<b>${esc(act)} ${esc(one)}</b>`);
    if (subject) bits.push(`<span>${esc(String(subject))}</span>`);
    if (row.entity === 'attendance') {
      const day = pick('session_date');
      const st = pick('status');
      if (day) bits.push(`<span class="muted num">${esc(t('attendance.sessionWord'))} ${esc(UI.date(String(day).slice(0, 10)))}</span>`);
      if (st) bits.push(`<span class="muted">${esc(t('attendance.' + st) || st)}</span>`);
    }
    if (row.entity === 'payments') {
      const amount = pick('amount');
      if (amount !== undefined && amount !== null && amount !== '') bits.push(`<span class="muted num">${esc(UI.money(Number(amount)))} ${esc(t('common.egp'))}</span>`);
    }
    if (row.entity === 'subscriptions') {
      const sessions = pick('sessions_total');
      const st = pick('status');
      if (sessions) bits.push(`<span class="muted">${esc(UI.count(Number(sessions), 'sessions'))}</span>`);
      if (st) bits.push(`<span class="muted">${esc(t('sub.status.' + st) || st)}</span>`);
    }
    return `<div class="audit-line">${bits.join('')}</div>`;
  }

  // the field-by-field record is for whoever needs it: it opens, it does not sit in the face of the page
  function auditDetail(detail, action, names) {
    const body = auditChange(detail, action, names);
    if (!body) return '';
    return `<details class="audit-more"><summary>${esc(t('audit.details'))}</summary>${body}</details>`;
  }

  // old rows were written with the word we renamed (حصة → تمرين). The record keeps its
  // snapshot; the screen shows it in the wording the rest of the product uses today.
  function plainAuditValue(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v).replace(/حصص/g, 'تمارين').replace(/حصة/g, 'تمرين');
  }

  function auditChange(detail, action, names) {
    const before = (detail && detail.before) || null;
    const after = (detail && detail.after) || null;
    if (!before && !after) return '';
    const NOISE = ['org_id', 'created_by', 'recorded_by', 'updated_by', 'id', 'entity_id', 'invited_by', 'assessed_by'];
    const b = before || {};
    const a = after || {};
    const empty = (x) => x === null || x === undefined || x === '';
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])]
      .filter((k) => !NOISE.includes(k))
      .filter((k) => !(empty(b[k]) && empty(a[k])))
      .slice(0, 6);
    if (!keys.length) return '';
    const label = (k) => esc(I18n.get('audit.field.' + k) || k);
    const show = (k, val) => {
      const map = names && names[k];
      if (map && val && map[val]) return map[val];
      return plainAuditValue(auditValue(val, k));
    };
    if (action === 'delete' && !after) {
      // what was removed: the snapshot is all that is left of the row
      // one «removed» for the row, not one per field: the list stays readable on a phone
      return `<div class="small"><span class="badge badge-absent">${esc(t('audit.deleted'))}</span></div>
      <ul class="audit-diff">${keys.map((k) => `<li>
        <span class="audit-key">${label(k)}</span>
        <span class="audit-old">${esc(show(k, b[k]))}</span>
      </li>`).join('')}</ul>`;
    }
    return `<ul class="audit-diff">${keys.map((k) => `<li>
        <span class="audit-key">${label(k)}</span>
        ${before ? `<span class="audit-old">${esc(show(k, b[k]))}</span><span class="audit-arrow">→</span>` : ''}
        <span class="audit-new">${esc(show(k, a[k]))}</span>
      </li>`).join('')}</ul>`;
  }

  function audit(d) {
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both

    const rows = d.audit?.rows || d.audit || [];
    const total = d.audit?.total ?? rows.length;
    const page = d.audit?.page || 0;
    const size = d.audit?.size || 25;
    const f = d.auditFilter || {};
    const from = page * size + 1;
    const to = Math.min(total, (page + 1) * size);
    return `
      <div class="section-title"><h1>${esc(t('audit.title'))}</h1><span class="muted">${esc(t('audit.subtitle'))}</span></div>
      <div class="card">
        <div class="card-body">
          <div class="row wrap audit-filters-toggle">
            <button class="btn btn-sm audit-filter-btn" data-action="audit-filters">${esc(t('audit.filters'))}</button>
          </div>
          <div class="row wrap audit-filters">
            <select class="select" data-role="audit-entity" aria-label="${esc(t('audit.entity'))}" style="max-width:190px">
              <option value="">${esc(t('audit.allEntities'))}</option>
              ${(d.facets?.entities || []).map((e) => `<option value="${esc(e)}" ${f.entity === e ? 'selected' : ''}>${esc((I18n.get('audit.ent.' + e) || e))}</option>`).join('')}
            </select>
            <select class="select" data-role="audit-actor" aria-label="${esc(t('audit.who'))}" style="max-width:190px">
              <option value="">${esc(t('audit.allPeople'))}</option>
              ${Object.entries(d.people || {}).map(([uid, name]) => `<option value="${esc(uid)}" ${f.actor === uid ? 'selected' : ''}>${esc(name)}</option>`).join('')}
            </select>
            <select class="select" data-role="audit-action" aria-label="${esc(t('audit.action'))}" style="max-width:160px">
              <option value="">${esc(t('audit.allActions'))}</option>
              ${(d.facets?.actions || []).map((a) => `<option value="${esc(a)}" ${f.action === a ? 'selected' : ''}>${esc(t('audit.act.' + a) || a)}</option>`).join('')}
            </select>
            ${UI.dateInput({ role: 'audit-from', value: f.from || '', style: 'max-width:160px' })}
            ${UI.dateInput({ role: 'audit-to', value: f.to || '', style: 'max-width:160px' })}
            <input class="input" data-role="audit-q" aria-label="${esc(t('audit.search'))}" placeholder="${esc(t('audit.search'))}" value="${esc(f.q || '')}" style="max-width:200px">
            <button class="btn btn-primary" data-action="audit-apply">${esc(t('audit.apply'))}</button>
            <button class="btn" data-action="audit-export">${esc(t('common.exportCsv'))}</button>
            ${(f.entity || f.action || f.from || f.to || f.q) ? `<button class="btn btn-ghost" data-action="audit-clear">${esc(t('audit.clear'))}</button>` : ''}
          </div>
        </div>
        <div class="card-body" style="padding:0">
          ${rows.length ? `
          ${narrow ? `<div class="mobile-list audit-cards">
            ${rows.map((r) => `<div class="ml-row audit-card">
              <div class="small audit-what">${auditLine(r, r.detail, d.swimmerNames || {}, { verb: true })}${auditDetail(r.detail, r.action, d.names)}</div>
              <div class="between small muted audit-meta">
                <span>${esc((d.people || {})[r.actor] || t('audit.system'))}</span>
                <span class="num">${esc(UI.date(r.at))} · ${esc(UI.time(UI.localClock(r.at)))}</span>
              </div>
            </div>`).join('')}
          </div>` : ''}
          ${narrow ? '' : `<table class="table audit-table">
            <thead><tr><th>${esc(t('audit.when'))}</th><th>${esc(t('audit.action'))}</th><th>${esc(t('audit.entity'))}</th><th>${esc(t('audit.what'))}</th><th>${esc(t('audit.who'))}</th></tr></thead>
            <tbody>${rows.map((r) => `<tr>
              <td class="num" style="white-space:nowrap"><span>${esc(UI.date(r.at))}</span> <span class="small muted">${esc(UI.time(UI.localClock(r.at)))}</span></td>
              <td><span class="badge badge-neutral">${esc(t('audit.act.' + r.action) || r.action)}</span></td>
              <td class="small">${esc(I18n.get('audit.ent.' + r.entity) || r.entity)}</td>
              <td class="small">${auditLine(r, r.detail, d.swimmerNames || {})}${auditDetail(r.detail, r.action, d.names)}</td>
              <td class="small">${esc((d.people || {})[r.actor] || t('audit.system'))}</td>
            </tr>`).join('')}</tbody></table>`}` : `<div class="empty"><h3>${esc(t('audit.empty'))}</h3><p class="muted">${esc(t('audit.emptyHint'))}</p></div>`}
        </div>
        ${total > size ? `<div class="card-body row" style="justify-content:space-between;align-items:center">
          <span class="small muted">${esc(t('audit.range').replace('{from}', UI.num(from)).replace('{to}', UI.num(to)).replace('{total}', UI.num(total)))}</span>
          <span class="row" style="gap:8px">
            <button class="btn btn-sm" data-action="audit-page" data-page="${page - 1}" ${page === 0 ? 'disabled' : ''}>${esc(t('audit.prev'))}</button>
            <button class="btn btn-sm" data-action="audit-page" data-page="${page + 1}" ${to >= total ? 'disabled' : ''}>${esc(t('audit.next'))}</button>
          </span>
        </div>` : ''}
      </div>`;
  }


  // ---------- reports (owner / manager) ----------
  function delta(cur, prev, { money = false } = {}) {
    if (!prev) return '';
    const change = Math.round(((cur - prev) / prev) * 100);
    if (!Number.isFinite(change) || change === 0) return `<span class="trend flat">${esc(t('reports.noChange'))}</span>`;
    const cls = change > 0 ? 'up' : 'down';
    const arrow = change > 0 ? '↑' : '↓';
    // one shape for every KPI: «أكثر بـ…» / «أقل بـ…» + the amount in its own unit
    const amount = money ? `${UI.money(Math.abs(cur - prev))} ${t('common.egp')}` : `${UI.num(Math.abs(change))}%`;
    const shown = `${t(change > 0 ? 'reports.moreBy' : 'reports.lessBy')} ${amount}`;
    return `<span class="trend ${cls}">${arrow} ${esc(shown)}</span>`;
  }

  // the demo swimmers are sample rows: they carry no academy difference
  function isDemo(r) {
    return /^ديمو|^Demo/.test(String((r && r.swimmer_name) || ''));
  }

  function reports(d) {
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both

    const att = d.attendance || [];
    const pays = d.payments || [];
    const groups = d.groups || [];
    const prev = d.prev || {};
    const range = d.range || 1;
    const rangeLabel = range === 12 ? t('reports.range12') : range === 3 ? t('reports.range3') : t('reports.range1');

    const present = att.filter((a) => a.status === 'present').length;
    const absent = att.filter((a) => a.status === 'absent').length;
    const excused = att.filter((a) => a.status === 'excused').length;
    const total = att.length;
    const rate = total ? Math.round((present / total) * 100) : 0;
    const revenue = pays.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const spent = (d.expenses || []).reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const pAtt = prev.attendance || [];
    const pPays = prev.payments || [];
    const pPresent = pAtt.filter((a) => a.status === 'present').length;
    const pRate = pAtt.length ? Math.round((pPresent / pAtt.length) * 100) : 0;
    const pRevenue = pPays.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    // one bar per month: the range itself, or the last six months for context on "1 month"
    const months = [];
    const end = new Date(`${d.to}T12:00:00`);
    const span = range === 1 ? 6 : range;
    for (let i = span - 1; i >= 0; i -= 1) {
      const dd = new Date(end.getFullYear(), end.getMonth() - i, 1);
      months.push(UI.localMonth(dd));
    }
    // the bars are the six months around the range, so they count every session in those
    // months — counting only the selected range drew zeros for every other month
    const series = (d.monthAtt && d.monthAtt.length) ? d.monthAtt : att;
    const points = months.map((m) => {
      const n = series.filter((a) => String(a.session_date).startsWith(m)).length;
      return { label: UI.monthYear(m).split(' ')[0], label2: UI.num(n), value: n };
    });

    const byGroup = groups.map((g) => {
      const rows = att.filter((a) => a.group_id === g.id);
      const p = rows.filter((a) => a.status === 'present').length;
      const ab = rows.filter((a) => a.status === 'absent').length;
      const ex = rows.filter((a) => a.status === 'excused').length;
      return { id: g.id, name: g.name, total: rows.length, present: p, absent: ab, excused: ex,
        rate: rows.length ? Math.round((p / rows.length) * 100) : null };
    }).filter((g) => g.total > 0).sort((a, b) => b.total - a.total);

    const swimmerNames = d.swimmerNames || {};
    const bySwimmerMap = new Map();
    for (const a of att) {
      const key = a.swimmer_id;
      const meta = (d.swimmerMeta || {})[key] || {};
      const row = bySwimmerMap.get(key) || { id: key, name: swimmerNames[key] || '—', group: meta.group || '', age: meta.age || '', birth: meta.birth || '', total: 0, present: 0, absent: 0, excused: 0 };
      row.total += 1;
      if (a.status === 'present') row.present += 1;
      else if (a.status === 'absent') row.absent += 1;
      else if (a.status === 'excused') row.excused += 1;
      bySwimmerMap.set(key, row);
    }
    const bySwimmer = [...bySwimmerMap.values()]
      .map((r) => ({ ...r, rate: r.total ? Math.round((r.present / r.total) * 100) : null }))
      .sort((a, b) => b.total - a.total);

    const methods = ['cash', 'transfer'].map((m) => {
      const rows = pays.filter((p) => p.method === m);
      return { method: m, count: rows.length, amount: rows.reduce((sum, p) => sum + Number(p.amount || 0), 0) };
    });

    // a range is one phrase in the reading direction, not two dates joined by a dash
    const periodText = UI.dateRange(d.from, d.to);

    return `
      <div class="between wrap">
        <div class="section-title"><h1>${esc(t('reports.title'))}</h1><span class="muted">${esc(periodText)}</span></div>
        <div class="row wrap">
          <div class="seg" role="group" aria-label="${esc(t('reports.range'))}">
            ${[1, 3, 12].map((r) => `<button class="seg-btn ${range === r ? 'on' : ''}" data-action="rep-range" data-range="${r}">${esc(r === 12 ? t('reports.range12') : r === 3 ? t('reports.range3') : t('reports.range1'))}</button>`).join('')}
          </div>
          <div class="rep-actions">
            <button class="btn" data-action="rep-csv">${esc(t('common.exportCsv'))}</button>
            <button class="btn" data-action="rep-pdf">${esc(t('reports.exportPdf'))}</button>
          </div>
        </div>
      </div>

      <details class="range-custom" ${d.custom ? 'open' : ''}>
        <summary>${esc(t('reports.custom'))}</summary>
        <div class="card" style="margin:8px 0 16px"><div class="card-body row wrap" style="gap:12px;align-items:flex-end">
          <div class="field" style="margin:0;min-width:160px"><label>${esc(t('reports.from'))}</label>${UI.dateInput({ role: 'rep-from', value: d.from })}</div>
          <div class="field" style="margin:0;min-width:160px"><label>${esc(t('reports.to'))}</label>${UI.dateInput({ role: 'rep-to', value: d.to })}</div>
          <button class="btn" data-action="rep-custom">${esc(t('reports.applyRange'))}</button>
          ${d.custom ? `<button class="btn btn-ghost" data-action="rep-range" data-range="${range}">${esc(t('reports.resetRange'))}</button>` : ''}
        </div></div>
      </details>

      <div class="grid grid-4" style="margin-bottom:18px">
        <div class="card kpi"><div class="label">${esc(t('reports.sessions'))}</div><div class="value num">${esc(UI.num(total))}</div>${delta(total, pAtt.length)}</div>
        <div class="card kpi"><div class="label">${esc(t('reports.rate'))}</div><div class="value num">${esc(UI.num(rate))}%</div>${delta(rate, pRate)}</div>
        <div class="card kpi"><div class="label">${esc(t('reports.revenue'))}</div><div class="value num">${esc(UI.money(revenue))}</div><div class="small muted">${esc(t('common.egp'))}</div>${delta(revenue, pRevenue, { money: true })}</div>
        <div class="card kpi"><div class="label">${esc(t('reports.paymentsCount'))}</div><div class="value num">${esc(UI.num(pays.length))}</div>${delta(pays.length, pPays.length)}</div>
        <div class="card kpi"><div class="label">${esc(t('reports.expenses'))}</div><div class="value num">${esc(UI.money(spent))}</div><div class="small muted">${esc(t('common.egp'))}</div></div>
        <div class="card kpi"><div class="label">${esc(t('reports.net'))}</div><div class="value num">${esc(UI.money(revenue - spent))}</div><div class="small muted">${esc(t('common.egp'))}</div></div>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-head"><h2>${esc(t('reports.chart'))}</h2><span class="small muted">${esc(range === 1 ? t('reports.last6') : rangeLabel)}</span></div>
        <div class="card-body">
          ${total ? Views1.barsChart(points, { height: 170 }) : `<div class="empty"><h3>${esc(t('reports.empty'))}</h3></div>`}
          <p class="small muted" style="margin-top:8px">${esc(t('reports.compareHint'))}</p>
        </div>
      </div>

      <div class="grid grid-2 reports-grid">
        <div class="card">
          <div class="card-head"><h2>${esc(t('reports.byGroup'))}</h2></div>
          <div class="card-body" style="padding:0">
            ${byGroup.length ? `${narrow ? '' : `<div class="table-wrap"><table class="table">
              <thead><tr><th>${esc(t('reports.group'))}</th><th>${esc(t('reports.count'))}</th><th>${esc(t('reports.present'))}</th><th>${esc(t('reports.absent'))}</th><th>${esc(t('reports.excused'))}</th><th class="num">${esc(t('reports.rateShort'))}</th></tr></thead>
              <tbody>${byGroup.map((g) => `<tr>
                <td>${esc(g.name)}</td>
                <td class="num">${esc(UI.num(g.total))}</td>
                <td class="num">${esc(UI.num(g.present))}</td>
                <td class="num">${esc(UI.num(g.absent))}</td>
                <td class="num">${esc(UI.num(g.excused))}</td>
                <td class="num">${g.rate === null ? '—' : esc(UI.num(g.rate)) + '%'}</td>
              </tr>`).join('')}</tbody></table></div>`}
              ${narrow ? `<div class="mobile-list">${byGroup.map((g) => `<div class="ml-row">
                <div class="between"><b>${esc(g.name)}</b><span class="num">${g.rate === null ? '—' : esc(UI.num(g.rate)) + '%'}</span></div>
                <div class="small muted">${esc(t('reports.present'))} ${esc(UI.num(g.present))} · ${esc(t('reports.absent'))} ${esc(UI.num(g.absent))} · ${esc(t('reports.excused'))} ${esc(UI.num(g.excused))}</div>
              </div>`).join('')}</div>` : ''}` : `<div class="empty"><h3>${esc(t('reports.empty'))}</h3></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('reports.byMethod'))}</h2></div>
          <div class="card-body" style="padding:0">
            ${narrow ? '' : `<div class="table-wrap"><table class="table">
              <thead><tr><th>${esc(t('reports.method'))}</th><th>${esc(t('reports.count'))}</th><th>${esc(t('reports.total'))}</th></tr></thead>
              <tbody>
                ${methods.map((m) => `<tr><td>${esc(t('payments.' + m.method))}</td><td class="num">${esc(UI.num(m.count))}</td><td class="num">${esc(UI.money(m.amount))} ${esc(t('common.egp'))}</td></tr>`).join('')}
                <tr><td><b>${esc(t('reports.total'))}</b></td><td class="num"><b>${esc(UI.num(pays.length))}</b></td><td class="num"><b>${esc(UI.money(revenue))} ${esc(t('common.egp'))}</b></td></tr>
              </tbody>
            </table></div>`}
            ${narrow ? `<div class="mobile-list">${methods.map((m) => `<div class="ml-row">
              <div class="between"><b>${esc(t('payments.' + m.method))}</b><span class="num">${esc(UI.money(m.amount))} ${esc(t('common.egp'))}</span></div>
              <div class="small muted">${esc(t('reports.count'))} ${esc(UI.num(m.count))}</div>
            </div>`).join('')}<div class="ml-row"><div class="between"><b>${esc(t('reports.total'))}</b><span class="num"><b>${esc(UI.money(revenue))} ${esc(t('common.egp'))}</b></span></div></div></div>` : ''}
            <p class="auth-note" style="padding:12px 16px">${esc(t('reports.note'))}</p>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:18px">
        <div class="card-head"><h2>${esc(t('reports.bySwimmer'))}</h2><div class="spacer"></div>
          <span class="small muted">${esc(t('reports.bySwimmerHint'))}</span></div>
        <div class="card-body" style="padding:0">
          ${bySwimmer.length ? `${narrow ? '' : `<div class="table-wrap"><table class="table">
            <thead><tr><th>${esc(t('payments.swimmer'))}</th><th>${esc(t('reports.group'))}</th><th>${esc(t('swimmers.birthDate'))}</th><th>${esc(t('swimmers.age'))}</th><th>${esc(t('reports.count'))}</th><th>${esc(t('reports.present'))}</th><th>${esc(t('reports.absent'))}</th><th>${esc(t('reports.excused'))}</th><th class="num">${esc(t('reports.rateShort'))}</th></tr></thead>
            <tbody>${bySwimmer.map((s) => `<tr>
              <td>${esc(s.name)}</td>
              <td class="small muted">${esc(s.group || '—')}</td>
              <td class="num small muted">${esc(s.birth ? UI.date(s.birth) : '—')}</td>
              <td class="num">${esc(s.age || '—')}</td>
              <td class="num">${esc(UI.num(s.total))}</td>
              <td class="num">${esc(UI.num(s.present))}</td>
              <td class="num">${esc(UI.num(s.absent))}</td>
              <td class="num">${esc(UI.num(s.excused))}</td>
              <td class="num">${s.rate === null ? '—' : esc(UI.num(s.rate)) + '%'}</td>
            </tr>`).join('')}</tbody></table></div>`}
            ${narrow ? `<div class="mobile-list">${bySwimmer.map((s) => `<div class="ml-row">
              <div class="between"><b>${esc(s.name)}</b><span class="num">${s.rate === null ? '—' : esc(UI.num(s.rate)) + '%'}</span></div>
              <div class="small muted">${esc(s.group || '—')}${s.birth ? ` · ${esc(UI.date(s.birth))}` : ''}${s.age ? ` · ${esc(UI.num(s.age))} ${esc(t('swimmers.years'))}` : ''}</div>
              <div class="small muted">${esc(t('reports.present'))} ${esc(UI.num(s.present))} · ${esc(t('reports.absent'))} ${esc(UI.num(s.absent))} · ${esc(t('reports.excused'))} ${esc(UI.num(s.excused))}</div>
            </div>`).join('')}</div>` : ''}` : `<div class="empty"><h3>${esc(t('reports.empty'))}</h3></div>`}
        </div>
      </div>
      ${(() => {
        const rows = d.balance || [];
        const today = UI.localISO();
        const frozen = rows.filter((r) => r.status === 'paused').length;
        const expired = rows.filter((r) => r.status === 'expired' || (r.ends_on_effective && r.ends_on_effective < today)).length;
        const finished = rows.filter((r) => r.exhausted).length;
        const ending = rows.filter((r) => !r.exhausted && Number(r.remaining) > 0 && Number(r.remaining) <= 2).length;
        return `<div class="grid grid-4">
          ${Views1.kpi(t('sub.paused'), UI.num(frozen), t('reports.stateFrozen'))}
          ${Views1.kpi(t('sub.expired'), UI.num(expired), t('reports.stateExpired'))}
          ${Views1.kpi(t('sub.finished'), UI.num(finished), t('reports.stateFinished'))}
          ${Views1.kpi(t('reports.stateEnding'), UI.num(ending), t('reports.stateEndingHint'))}
        </div>`;
      })()}
      <div class="card">
        <div class="card-head"><h2>${esc(t('reports.balanceTitle'))}</h2><div class="spacer"></div>
          <span class="badge ${(d.balance || []).filter((r) => !isDemo(r)).some((r) => Number(r.difference) !== 0) ? 'badge-excused' : 'badge-present'}">${(d.balance || []).filter((r) => !isDemo(r)).some((r) => Number(r.difference) !== 0) ? esc(t('reports.balanceOff')) : esc(t('reports.balanceOk'))}</span></div>
        <div class="card-body" style="padding:0">
          ${(d.balance || []).length ? `${narrow ? '' : `<table class="table inv-table-only">
            <thead><tr><th>${esc(t('payments.swimmer'))}</th><th>${esc(t('sub.state'))}</th><th>${esc(t('reports.period'))}</th><th>${esc(t('swimmers.total'))}</th><th>${esc(t('swimmers.used'))}</th><th>${esc(t('reports.presentInWindow'))}</th><th>${esc(t('reports.difference'))}</th></tr></thead>
            <tbody>${(d.balance || []).map((r) => `<tr>
              <td>${esc(r.swimmer_name)}${isDemo(r) ? ` <span class="badge badge-neutral">${esc(t('reports.demoRow'))}</span>` : ''}</td>
              <td><span class="badge ${r.status === 'paused' ? 'badge-frozen' : r.exhausted ? 'badge-finished' : r.status === 'expired' || r.status === 'cancelled' ? 'badge-neutral' : 'badge-present'}">${esc(subStatusLine({ status: r.status, exhausted: r.exhausted, ends_on_effective: r.ends_on_effective, frozen_until: r.frozen_until, frozen_reason: r.frozen_reason }, null))}</span></td>
              <td class="num small">${esc(UI.dmy(r.starts_on))}</td>
              <td class="num">${esc(UI.num(r.sessions_total))}</td>
              <td class="num">${esc(UI.num(r.sessions_used))}</td>
              <td class="num">${esc(UI.num(r.present_in_window))}</td>
              <td class="num">${isDemo(r) ? '—' : Number(r.difference) === 0 ? '0' : `<b>${esc(UI.num(r.difference))}</b>`}</td>
            </tr>`).join('')}</tbody></table>`}
          ${narrow ? `<div class="inv-cards">${(d.balance || []).map((r) => `<div class="inv-card">
            <div class="between"><b>${esc(r.swimmer_name)}</b><span class="num small muted">${esc(UI.dmy(r.starts_on))}</span></div>
            <div class="between small"><span class="muted">${esc(t('sub.state'))}</span><span class="badge ${r.status === 'paused' ? 'badge-frozen' : r.exhausted ? 'badge-finished' : r.status === 'expired' || r.status === 'cancelled' ? 'badge-neutral' : 'badge-present'}">${esc(subStatusLine({ status: r.status, exhausted: r.exhausted, ends_on_effective: r.ends_on_effective, frozen_until: r.frozen_until, frozen_reason: r.frozen_reason }, null))}</span></div>
            <div class="between small"><span>${esc(t('swimmers.total'))} ${esc(UI.num(r.sessions_total))} · ${esc(t('swimmers.used'))} ${esc(UI.num(r.sessions_used))}</span>
              <span>${esc(t('reports.presentInWindow'))} ${esc(UI.num(r.present_in_window))}</span></div>
            <div class="between small"><span class="muted">${esc(t('reports.difference'))}</span><b class="num">${isDemo(r) ? '—' : esc(UI.num(r.difference))}</b></div>
          </div>`).join('')}</div>` : ''}`
            : `<div class="empty"><h3>${esc(t('common.empty'))}</h3></div>`}
        </div>
        <p class="muted small" style="padding:0 18px 14px">${esc(t('reports.balanceHint'))}</p>
      </div>`;
  }

  function me(d) {
    const s = d.me;
    if (!s) {
      return `<div class="section-title"><h1>${esc(t('me.title'))}</h1></div>
        <div class="card"><div class="empty"><h3>${esc(t('me.noRecords'))}</h3></div></div>`;
    }
    // one subscription is the normal case; the list is here because a swimmer can hold
    // more than one active at a time and the card must show all of them, not just the newest
    const known = Array.isArray(s.subscriptions);
    // a package that used all its sessions, or expired, or was cancelled, is still the swimmer's
    // current package: it keeps its numbers on the card and it is not counted as "active"
    const live = (s.subscriptions || []).filter((x) => x.status === 'active' || x.status === 'paused');
    const closed = (s.subscriptions || []).filter((x) => ['cancelled', 'expired'].includes(x.status));
    const latest = s.subscription || live[0] || closed[0] || null;
    const exhausted = !!(latest && Number(latest.sessions_total) > 0 && Number(latest.sessions_used) >= Number(latest.sessions_total));
    const latestStatus = latest ? (exhausted ? 'finished' : latest.status) : null;
    const totalSessions = latest ? Number(latest.sessions_total) : null;
    const used = latest ? Number(latest.sessions_used) : null;
    const left = totalSessions === null ? null : totalSessions - used;

    const att = (d.attendance || []).slice()
      .sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)));
    const present = att.filter((a) => a.status === 'present').length;
    const rate = att.length ? Math.round((present / att.length) * 100) : 0;
    const pays = d.payments || [];
    const total = pays.reduce((n, p) => n + Number(p.amount), 0);

    const showAllAtt = !!API.state.showAllAtt;
    const narrow = window.matchMedia('(max-width:620px)').matches;   // one layout per screen, never both
    // package names are stored in both languages; the card speaks the one on screen
    const pkgName = (x) => (I18n.locale() === 'en' && x.package_en ? x.package_en : x.package);

    const slotsOf = (g) => (g.group_sessions || []).slice()
      .sort((a, b) => a.day_of_week - b.day_of_week || String(a.starts_at).localeCompare(String(b.starts_at)));
    const coaches = [...new Set((s.groups || []).map((g) => g.coach).filter(Boolean))];
    const branches = [...new Set((s.groups || []).map((g) => g.branch).filter(Boolean))];
    const now = new Date();
    let next = null;
    (s.groups || []).forEach((g) => slotsOf(g).forEach((slot) => {
      const [h, mi] = String(slot.starts_at).split(':').map(Number);
      const when = new Date(now);
      when.setDate(when.getDate() + ((slot.day_of_week - when.getDay() + 7) % 7));
      when.setHours(h, mi, 0, 0);
      if (when <= now) when.setDate(when.getDate() + 7);
      if (!next || when < next.at) next = { at: when, group: g.name, starts: slot.starts_at };
    }));

    const payTable = () => `<table class="table inv-table-only">
      <thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('payments.method'))}</th><th>${esc(t('payments.amount'))}</th><th></th></tr></thead>
      <tbody>${pays.map((p) => `<tr>
        <td class="num">${esc(UI.date(p.paid_on))}</td>
        <td><span class="badge badge-neutral">${esc(t('payments.' + p.method))}</span></td>
        <td class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</td>
        <td style="text-align:end"><button class="btn btn-sm btn-ghost" data-action="open-invoice" data-id="${p.id}">${esc(t('payments.receipt'))}</button></td>
      </tr>`).join('')}</tbody></table>`;
    const payCards = () => `<div class="inv-cards">${pays.map((p) => `<div class="inv-card">
      <div class="between">
        <span class="num small muted">${esc(UI.dmy(p.paid_on))}</span>
        <span class="num"><b>${esc(UI.money(p.amount))}</b> ${esc(t('common.egp'))}</span>
      </div>
      <div class="between small muted">
        <span>${esc(t('payments.method'))}: ${esc(t('payments.' + p.method))}</span>
      </div>
      <button class="btn inv-open" data-action="open-invoice" data-id="${p.id}">${esc(t('payments.receipt'))}</button>
    </div>`).join('')}</div>`;
    const paymentsBlock = pays.length ? (narrow ? payCards() : payTable())
      : `<div class="empty"><h3>${esc(t('portal.noPayments'))}</h3></div>`;

    return `
      <div class="section-title"><h1>${esc(t('me.title'))}</h1><span class="muted">${esc(t('me.subtitle'))}</span></div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-head">
          <div class="row"><div class="avatar">${esc(UI.initials(s.full_name))}</div>
            <div><h2>${esc(s.full_name)}</h2><div class="small muted">${s.groups.map((g) => esc(g.name)).join(' · ') || esc(t('me.noGroup'))}</div></div></div>
          <div class="spacer"></div>
          <span class="badge ${!latestStatus || latestStatus === 'finished' ? 'badge-finished' : latestStatus === 'paused' ? 'badge-frozen' : latestStatus === 'active' ? 'badge-present' : 'badge-neutral'}">${!known ? '…' : !latest ? esc(t('swimmers.noSub')) : latestStatus === 'finished' ? esc(t('sub.finished')) : latestStatus === 'paused' ? esc(t('sub.paused')) : latestStatus === 'cancelled' ? esc(t('sub.cancelled')) : latestStatus === 'expired' ? esc(t('sub.expired')) : esc(t('me.active'))}</span>
        </div>
        ${(() => {
          // the swimmer reads the same sentence the office reads: why it stopped and until when
          const st = (d.myStates || []).find((x) => x.swimmer_id === s.id && x.status === 'paused');
          if (!st || !st.frozen_until) return '';
          return `<div style="padding:0 20px 14px;font-size:14px;color:var(--ink-2)">${esc(st.frozen_reason
            ? t('sub.statusFrozenReason', { date: UI.dmy(st.frozen_until), reason: st.frozen_reason })
            : t('sub.statusFrozen', { date: UI.dmy(st.frozen_until) }))}</div>`;
        })()}
      </div>

      ${narrow ? `<div class="card"><div class="card-body stack" style="gap:14px">
        <div class="between"><span class="muted">${esc(t('me.remaining'))}</span>
          <span class="num"><b style="font-size:20px">${!known ? '…' : left === null ? '—' : esc(UI.num(left))}</b>
            ${totalSessions === null ? '' : `<span class="small muted">${esc(t('swimmers.outOf', { total: UI.num(totalSessions) }))}</span>`}</span></div>
        <div class="between"><span class="muted">${esc(t('attendance.rate'))}</span>
          <span class="num"><b style="font-size:20px">${esc(UI.num(rate))}%</b>
            <span class="small muted">${esc(t('me.attendedOf', { present: UI.num(present), total: UI.num(att.length) }))}</span></span></div>
        <div class="between"><span class="muted">${esc(t('me.totalPaid'))}</span>
          <span class="num"><b style="font-size:20px">${esc(UI.money(total))}</b>
            <span class="small muted">${esc(t('common.egp'))} · ${esc(UI.count(pays.length, 'payments'))}</span></span></div>
      </div></div>` : `<div class="grid grid-3">
        ${Views1.kpi(t('me.remaining'), !known ? '…' : left === null ? '—' : UI.num(left),
          totalSessions === null ? t('swimmers.noSub') : t('swimmers.outOf', { total: UI.num(totalSessions) }),
          totalSessions ? Math.round((left / totalSessions) * 100) : undefined)}
        ${Views1.kpi(t('attendance.rate'), rate + '%',
          t('me.attendedOf', { present: UI.num(present), total: UI.num(att.length) }), rate)}
        ${Views1.kpi(t('me.totalPaid'), UI.money(total) + ' ' + t('common.egp'), UI.count(pays.length, 'payments'))}
      </div>`}

      <div class="card">
        <div class="card-head"><h2>${esc(t('swimmers.coachBranch'))}</h2><div class="spacer"></div>
          ${live.length > 1 ? `<span class="badge badge-excused">${esc(t('swimmers.overlapWarn'))}</span>` : ''}
          <button class="btn btn-sm" data-action="go-passport" data-id="${s.id}">${esc(t('passport.title'))}</button></div>
        <div class="card-body stack">
          <div class="between"><span class="muted">${esc(t('groups.coach'))}</span><span>${coaches.length ? coaches.map(esc).join(' · ') : '—'}</span></div>
          <div class="between"><span class="muted">${esc(t('groups.branch'))}</span><span>${branches.length ? branches.map(esc).join(' · ') : '—'}</span></div>
          <div class="between"><span class="muted">${esc(t('swimmers.nextSession'))}</span><span>${next ? `${esc(t('groups.daysShort')[next.at.getDay()])} ${esc(UI.time(next.starts))} · ${esc(next.group)}` : esc(t('swimmers.noNext'))}</span></div>
          <div class="stack" style="gap:6px">
            <span class="muted small">${esc(t('swimmers.activeSubs'))} · ${esc(UI.num(live.filter((x) => x.status === 'active' && !(Number(x.sessions_total) > 0 && Number(x.sessions_used) >= Number(x.sessions_total))).length))} ${esc(t('sub.activeWord'))}</span>
            ${(live.length || latest) ? (live.length ? live : [latest]).map((x) => `<div class="between small">
              <span>${esc(pkgName(x) || t('swimmers.subscription'))} · ${esc(UI.dmy(x.starts_on))}${x.ends_on ? ` · ${esc(t('swimmers.validUntil'))} ${esc(UI.dmy(x.ends_on))}` : ''}</span>
              <span class="num">${esc(UI.num(x.sessions_used))} <span class="muted">${esc(t('common.ofN'))}</span> ${esc(UI.num(x.sessions_total))}</span>
            </div>`).join('') : `<span class="small muted">${esc(t('swimmers.noSub'))}</span>`}
          </div>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h2>${esc(t('me.schedule'))}</h2></div>
          <div class="card-body stack">
            ${s.groups.length ? s.groups.map((g) => {
              const slots = slotsOf(g);
              const when = slots.map((x) => `${esc(t('groups.daysShort')[x.day_of_week])} ${esc(UI.time(x.starts_at))}`).join(' · ');
              return `<div class="stack" style="gap:4px"><b>${esc(g.name)}</b>
                <span class="small muted mono">${when || esc(t('groups.noSchedule'))}</span></div>`;
            }).join('') : `<span class="muted small">${esc(t('me.noGroup'))}</span>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>${esc(t('me.attendance'))}</h2><div class="spacer"></div>
            <span class="badge badge-neutral">${esc(UI.count(att.length, 'sessions'))}</span>
            ${att.length > 12 ? `<button class="btn btn-sm btn-ghost" data-action="toggle-attendance">${esc(showAllAtt ? t('swimmers.showLess') : t('swimmers.allAttendance'))}</button>` : ''}</div>
          <div class="card-body" style="padding:0;max-height:340px;overflow:auto">
            ${att.length ? `<table class="table"><tbody>${att.slice(0, showAllAtt ? att.length : 12).map((a) => `<tr>
              <td class="num">${esc(UI.date(a.session_date))}</td>
              <td>${UI.badgeFor(a.status)}</td>
            </tr>`).join('')}</tbody></table>` : `<div class="empty"><h3>${esc(t('me.noRecords'))}</h3></div>`}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h2>${esc(t('me.payments'))}</h2><div class="spacer"></div>
          <span class="badge badge-neutral">${esc(UI.money(total))} ${esc(t('common.egp'))} · ${esc(UI.count(pays.length, 'payments'))}</span></div>
        <div class="card-body" style="padding:0">
          ${paymentsBlock}
        </div>
      </div>`;
  }

  // ---- assessment: the ladder, the skills of the level, and one decision ----
  function assessment(d) {
    const p = d.payload || {};
    const levels = p.levels || [];
    const cur = levels.find((l) => l.name === p.current) || levels[0] || null;
    const idx = cur ? levels.findIndex((l) => l.id === cur.id) : -1;
    const next = idx >= 0 ? levels[idx + 1] : null;
    const sw = d.swimmer || {};
    const canAssess = d.canAssess;
    const hist = p.history || [];
    const dec = (h) => t('assess.decision.' + h);

    return `<div class="page-head">
      <div><h1>${esc(t('nav.assess'))}</h1>
        <p class="muted small">${esc(t('assess.hint'))}</p></div>
      <div class="spacer"></div>
      <select class="select" data-role="assess-swimmer" aria-label="${esc(t('assess.pickSwimmer'))}">
        ${(d.swimmers || []).map((x) => `<option value="${esc(x.id)}" ${x.id === sw.id ? 'selected' : ''}>${esc(x.full_name)}</option>`).join('')}
      </select>
    </div>

    ${!sw.id ? `<div class="card"><div class="empty"><h3>${esc(t('assess.pickSwimmer'))}</h3></div></div>` : `
    <div class="card">
      <div class="card-head"><h2>${esc(sw.full_name)}</h2><div class="spacer"></div>
        <span class="badge">${esc(p.current || t('assess.noLevel'))}</span></div>
      <div class="card-body stack">
        <div class="ladder">${levels.map((l, i) => `<span class="rung ${i < idx ? 'done' : i === idx ? 'now' : 'next'}">${esc(l.name)}</span>`).join('')}</div>
        ${cur ? `<div class="skills">${(cur.skills || []).map((k) => `<div class="skill-row" data-skill="${esc(k.name)}">
          <span>${esc(k.name)}</span>
          <span class="stars" role="group" aria-label="${esc(k.name)}">
            ${[1, 2, 3, 4, 5].map((n) => `<button class="star" data-action="assess-score" data-skill="${esc(k.name)}" data-score="${n}" ${canAssess ? '' : 'disabled'}>${n}</button>`).join('')}
          </span></div>`).join('')}</div>` : ''}
        <div class="row" style="gap:8px;flex-wrap:wrap">
          ${['stay', 'up', 'down'].map((k) => `<label class="chip"><input type="radio" name="assess-decision" value="${k}" ${k === 'stay' ? 'checked' : ''} ${canAssess ? '' : 'disabled'}> ${esc(dec(k))}${k === 'up' && next ? ` → ${esc(next.name)}` : ''}</label>`).join('')}
        </div>
        <input class="input" name="assess-note" placeholder="${esc(t('assess.notePlaceholder'))}" ${canAssess ? '' : 'disabled'}>
        <p class="small muted">${esc(t('assess.downRule'))}</p>
        <button class="btn btn-primary" data-action="save-assessment" ${canAssess ? '' : 'disabled'}>${esc(t('assess.save'))}</button>
      </div>
    </div>

    ${(d.unknown || []).length ? `<div class="card">
      <div class="card-head"><h2>${esc(t('assess.unknownTitle'))}</h2></div>
      <div class="card-body stack">
        <p class="small muted">${esc(t('assess.unknownHint'))}</p>
        ${(d.unknown || []).map((u) => `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
          <strong>${esc(u.level)}</strong><span class="badge">${esc(String(u.count))}</span>
          <div class="spacer"></div>
          <select class="select" data-role="lvl-for" data-text="${esc(u.level)}">
            ${levels.map((l) => `<option value="${esc(l.id)}" ${(d.picks || {})[u.level] === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
          </select>
          <button class="btn btn-sm btn-primary" data-action="assign-level" data-text="${esc(u.level)}" ${canAssess ? '' : 'disabled'}>${esc(t('assess.assign'))}</button>
        </div>`).join('')}
        <button class="btn" data-action="map-levels" ${canAssess ? '' : 'disabled'}>${esc(t('assess.mapAuto'))}</button>
      </div>
    </div>` : ''}

    <div class="card">
      <div class="card-head"><h2>${esc(t('assess.history'))}</h2></div>
      <div class="card-body" style="padding:0">
        ${hist.length ? `<table class="table"><thead><tr><th>${esc(t('assess.when'))}</th><th>${esc(t('assess.level'))}</th><th>${esc(t('assess.decisionLabel'))}</th><th>${esc(t('assess.who'))}</th><th>${esc(t('assess.note'))}</th></tr></thead>
        <tbody>${hist.map((h) => `<tr>
          <td class="num">${esc(String(h.at || '').slice(0, 10))}</td>
          <td>${esc(h.level || '')}</td>
          <td><span class="badge badge-${h.decision === 'up' ? 'present' : h.decision === 'down' ? 'absent' : 'neutral'}">${esc(dec(h.decision))}</span></td>
          <td>${esc(h.by || '—')}</td>
          <td class="small">${esc(h.note || '')}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty"><p class="muted">${esc(t('assess.noHistory'))}</p></div>`}
      </div>
    </div>`}`;
  }

  function coachHours(d) {
    const rows = d.rows || [];
    const people = d.coaches || [];
    const members = d.members || [];
    const nameOf = (id) => {
      const m = members.find((x) => x.user_id === id);
      return m ? (m.full_name || '—') : '—';
    };
    const canApprove = !!d.canApprove;
    const month = d.month || '';
    const st = (s) => t('hours.status.' + s);
    const pending = rows.filter((r) => r.status === 'pending').length;

    return `<div class="page-head">
      <div><h1>${esc(t('nav.hours'))}</h1>
        <p class="muted small">${esc(t('hours.hint'))}</p></div>
      <div class="spacer"></div>
      <input class="input" type="month" data-role="hours-month" value="${esc(month)}" aria-label="${esc(t('hours.month'))}">
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('hours.logDay'))}</h2></div>
      <div class="card-body stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <select class="select" name="hours-coach" aria-label="${esc(t('hours.coach'))}">
            ${people.map((m) => `<option value="${esc(m.user_id)}">${esc(m.full_name || m.user_id)}</option>`).join('')}
          </select>
          <input class="input" type="date" name="hours-date" value="${esc(d.today || '')}" aria-label="${esc(t('hours.date'))}">
          <input class="input" type="number" name="hours-count" min="0.5" max="24" step="0.5" placeholder="${esc(t('hours.hours'))}" aria-label="${esc(t('hours.hours'))}">
          <input class="input" name="hours-note" placeholder="${esc(t('hours.note'))}" aria-label="${esc(t('hours.note'))}">
        </div>
        <button class="btn btn-primary" data-action="log-hours">${esc(t('hours.save'))}</button>
        <p class="small muted">${esc(t('hours.approveRule'))}</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('hours.days'))}</h2><div class="spacer"></div>
        ${pending ? `<span class="badge">${esc(t('hours.pendingCount'))} ${pending}</span>` : ''}</div>
      <div class="card-body" style="padding:0">
        ${rows.length ? `<table class="table"><thead><tr>
          <th>${esc(t('hours.date'))}</th><th>${esc(t('hours.coach'))}</th><th>${esc(t('hours.hours'))}</th>
          <th>${esc(t('hours.loggedBy'))}</th><th>${esc(t('hours.statusLabel'))}</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `<tr data-hours="${esc(r.id)}">
            <td class="num">${esc(String(r.work_date || '').slice(0, 10))}</td>
            <td>${esc(nameOf(r.coach_id))}</td>
            <td class="num">${esc(String(r.hours))}</td>
            <td class="small muted">${esc(nameOf(r.logged_by))}</td>
            <td><span class="badge badge-${r.status === 'approved' ? 'present' : r.status === 'rejected' ? 'absent' : 'neutral'}">${esc(st(r.status))}</span>
              ${r.edit_reason ? `<div class="small muted">${esc(r.edit_reason)}</div>` : ''}</td>
            <td class="nowrap">${canApprove && r.status === 'pending' ? `
              <input class="input input-sm" name="reason-${esc(r.id)}" placeholder="${esc(t('hours.rejectReason'))}" style="max-width:160px">
              <button class="btn btn-sm btn-primary" data-action="approve-hours" data-id="${esc(r.id)}" data-ok="1">${esc(t('hours.approve'))}</button>
              <button class="btn btn-sm" data-action="approve-hours" data-id="${esc(r.id)}" data-ok="0">${esc(t('hours.reject'))}</button>` : ''}</td>
          </tr>`).join('')}</tbody></table>`
        : `<div class="empty"><p class="muted">${esc(t('hours.none'))}</p></div>`}
      </div>
    </div>`;
  }

  function payroll(d) {
    const rep = d.report || { coaches: [], grand_total: 0 };
    const list = rep.coaches || [];
    const month = d.month || '';
    const canEdit = !!d.canEdit;
    const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

    return `<div class="page-head">
      <div><h1>${esc(t('nav.payroll'))}</h1>
        <p class="muted small">${esc(t('payroll.hint'))}</p></div>
      <div class="spacer"></div>
      <input class="input" type="month" data-role="payroll-month" value="${esc(month)}" aria-label="${esc(t('hours.month'))}">
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('payroll.month'))}</h2><div class="spacer"></div>
        <span class="badge">${esc(month)}</span></div>
      <div class="card-body" style="padding:0">
        ${list.length ? `<div class="pay-cards">${list.map((c) => `<div class="pay-card">
          <div class="pay-card-head"><strong>${esc(c.name)}</strong><span>${esc(money(c.total))}</span></div>
          <div class="pay-card-row"><span>${esc(t('payroll.days'))}</span><b>${esc(String(c.days))}</b></div>
          <div class="pay-card-row"><span>${esc(t('hours.hours'))}</span><b>${esc(String(c.hours))}</b></div>
          <div class="pay-card-row"><span>${esc(t('payroll.rate'))}</span><b>${canEdit ? `<input class="input input-sm" type="number" min="0" step="1" name="rate-${esc(c.coach_id)}" value="${esc(String(c.rate))}" style="width:80px"> <button class="btn btn-sm" data-action="set-rate" data-id="${esc(c.coach_id)}">${esc(t('payroll.saveRate'))}</button>` : esc(money(c.rate))}</b></div>
          <div class="pay-card-row"><span>${esc(t('payroll.base'))}</span><b>${esc(money(c.base))}</b></div>
          <div class="pay-card-row"><span>${esc(t('payroll.bonus'))}</span><b>${esc(money(c.bonus))}</b></div>
          <div class="pay-card-row"><span>${esc(t('payroll.deduction'))}</span><b>${esc(money(c.deduction))}</b></div>
          ${c.pending_days ? `<div class="pay-card-row"><span>${esc(t('payroll.pending'))}</span><b>${esc(String(c.pending_days))}</b></div>` : ''}
        </div>`).join('')}<div class="pay-card pay-card-total"><span>${esc(t('payroll.grandTotal'))}</span><strong>${esc(money(rep.grand_total))}</strong></div></div>
        <div class="pay-table"><table class="table"><thead><tr>
          <th>${esc(t('hours.coach'))}</th><th>${esc(t('payroll.days'))}</th><th>${esc(t('hours.hours'))}</th>
          <th>${esc(t('payroll.rate'))}</th><th>${esc(t('payroll.base'))}</th>
          <th>${esc(t('payroll.bonus'))}</th><th>${esc(t('payroll.deduction'))}</th>
          <th>${esc(t('payroll.total'))}</th></tr></thead>
          <tbody>${list.map((c) => `<tr data-coach="${esc(c.coach_id)}">
            <td>${esc(c.name)}${c.pending_days ? `<div class="small muted">${esc(t('payroll.pending'))} ${c.pending_days}</div>` : ''}</td>
            <td class="num">${esc(String(c.days))}</td>
            <td class="num">${esc(String(c.hours))}</td>
            <td class="num">${canEdit ? `<span class="row" style="gap:4px"><input class="input input-sm" type="number" min="0" step="1" name="rate-${esc(c.coach_id)}" value="${esc(String(c.rate))}" style="width:80px"><button class="btn btn-sm" data-action="set-rate" data-id="${esc(c.coach_id)}">${esc(t('payroll.saveRate'))}</button></span>` : esc(money(c.rate))}</td>
            <td class="num">${esc(money(c.base))}</td>
            <td class="num">${esc(money(c.bonus))}</td>
            <td class="num">${esc(money(c.deduction))}</td>
            <td class="num"><strong>${esc(money(c.total))}</strong></td>
          </tr>`).join('')}</tbody>
          <tfoot><tr><th colspan="7">${esc(t('payroll.grandTotal'))}</th><th class="num">${esc(money(rep.grand_total))}</th></tr></tfoot>
        </table></div>` : `<div class="empty"><p class="muted">${esc(t('payroll.none'))}</p></div>`}
      </div>
    </div>

    ${canEdit ? `<div class="card">
      <div class="card-head"><h2>${esc(t('payroll.addAdjustment'))}</h2></div>
      <div class="card-body stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <select class="select" name="adj-coach">${list.map((c) => `<option value="${esc(c.coach_id)}">${esc(c.name)}</option>`).join('')}</select>
          <select class="select" name="adj-kind">
            <option value="bonus">${esc(t('payroll.bonus'))}</option>
            <option value="deduction">${esc(t('payroll.deduction'))}</option>
          </select>
          <input class="input" type="number" min="1" step="1" name="adj-amount" placeholder="${esc(t('payroll.amount'))}">
          <input class="input" name="adj-reason" placeholder="${esc(t('payroll.reason'))}">
        </div>
        <button class="btn btn-primary" data-action="add-adjustment">${esc(t('payroll.add'))}</button>
        <p class="small muted">${esc(t('payroll.reasonRule'))}</p>
      </div>
    </div>` : ''}`;
  }

  function exportData(d) {
    const canExport = !!d.canExport;
    const sets = [
      { what: 'swimmers', title: t('export.swimmers'), hint: t('export.swimmersHint') },
      { what: 'payments', title: t('export.payments'), hint: t('export.paymentsHint'), dated: true },
      { what: 'attendance', title: t('export.attendance'), hint: t('export.attendanceHint'), dated: true },
      { what: 'subscriptions', title: t('export.subscriptions'), hint: t('export.subscriptionsHint'), dated: true },
    ];
    if (!canExport) {
      return `<div class="page-head"><div><h1>${esc(t('nav.export'))}</h1></div></div>
        <div class="card"><div class="empty"><p class="muted">${esc(t('export.denied'))}</p></div></div>`;
    }
    return `<div class="page-head">
      <div><h1>${esc(t('nav.export'))}</h1>
        <p class="muted small">${esc(t('export.hint'))}</p></div>
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('export.sheets'))}</h2></div>
      <div class="card-body stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" type="date" name="export-from" aria-label="${esc(t('export.from'))}" placeholder="${esc(t('export.from'))}">
          <input class="input" type="date" name="export-to" aria-label="${esc(t('export.to'))}" placeholder="${esc(t('export.to'))}">
          <span class="small muted">${esc(t('export.rangeHint'))}</span>
        </div>
        ${sets.map((s) => `<div class="export-row">
          <div><strong>${esc(s.title)}</strong><div class="small muted">${esc(s.hint)}</div></div>
          <div class="spacer"></div>
          <button class="btn" data-action="export-csv" data-what="${esc(s.what)}">${esc(t('export.download'))}</button>
        </div>`).join('')}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('export.backup'))}</h2></div>
      <div class="card-body stack">
        <p class="small muted">${esc(t('export.backupHint'))}</p>
        <button class="btn btn-primary" data-action="export-backup">${esc(t('export.backupBtn'))}</button>
      </div>
    </div>`;
  }

  function importSheet(d) {
    const prev = d.preview || null;
    const rows = (prev && prev.rows) || [];
    const canImport = !!d.canImport;
    const reason = (r) => t('import.reason.' + r) || r;
    if (!canImport) {
      return `<div class="page-head"><div><h1>${esc(t('nav.import'))}</h1></div></div>
        <div class="card"><div class="empty"><p class="muted">${esc(t('import.denied'))}</p></div></div>`;
    }
    return `<div class="page-head">
      <div><h1>${esc(t('nav.import'))}</h1>
        <p class="muted small">${esc(t('import.hint'))}</p></div>
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('import.paste'))}</h2></div>
      <div class="card-body stack">
        <p class="small muted">${esc(t('import.columns'))}</p>
        <textarea class="input" name="import-text" rows="6" dir="ltr" placeholder="child,guardian,phone,email,birth_date,group,package">${esc(d.text || '')}</textarea>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" data-action="import-preview">${esc(t('import.preview'))}</button>
          ${prev ? `<button class="btn btn-ghost" data-action="import-clear">${esc(t('import.clear'))}</button>` : ''}
        </div>
        <input type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-role="import-file" class="input">
      </div>
    </div>

    ${prev ? `<div class="card">
      <div class="card-head"><h2>${esc(t('import.result'))}</h2><div class="spacer"></div>
        <span class="badge badge-${prev.ok ? 'present' : 'absent'}">${prev.ok ? esc(t('import.ready')) : esc(t('import.blocked'))}</span></div>
      <div class="card-body stack">
        <div class="row" style="gap:14px;flex-wrap:wrap">
          <span class="small">${esc(t('import.total'))}: <strong>${prev.total}</strong></span>
          <span class="small">${esc(t('import.errors'))}: <strong>${prev.errors}</strong></span>
          <span class="small">${esc(t('import.warnings'))}: <strong>${prev.warnings}</strong></span>
        </div>
        <div style="overflow-x:auto">
        <table class="table"><thead><tr>
          <th>#</th><th>${esc(t('import.child'))}</th><th>${esc(t('import.guardian'))}</th>
          <th>${esc(t('import.phone'))}</th><th>${esc(t('import.group'))}</th><th>${esc(t('import.package'))}</th>
          <th>${esc(t('import.status'))}</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="imp-${esc(r.status)}">
          <td class="num">${esc(String(r.row))}</td>
          <td>${esc(r.child || '—')}</td>
          <td>${esc(r.guardian || '—')}</td>
          <td class="num" dir="ltr">${esc(r.phone || '—')}</td>
          <td>${esc(r.group || '—')}</td>
          <td>${esc(r.package || '—')}</td>
          <td><span class="badge badge-${r.status === 'ok' ? 'present' : r.status === 'warn' ? 'neutral' : 'absent'}">${esc(t('import.state.' + r.status))}</span>
            ${r.reason ? `<div class="small muted">${esc(reason(r.reason))}</div>` : ''}</td>
        </tr>`).join('')}</tbody></table></div>
        <button class="btn btn-primary" data-action="import-commit" ${prev.ok ? '' : 'disabled'}>${esc(t('import.save'))}</button>
        <p class="small muted">${esc(t('import.saveHint'))}</p>
      </div>
    </div>` : ''}`;
  }

  function setup(d) {
    const step = d.step || 1;
    const branches = d.branches || [];
    const packages = d.packages || [];
    const groups = d.groups || [];
    const members = d.members || [];
    const steps = [t('setup.step1'), t('setup.step2'), t('setup.step3'), t('setup.step4')];
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => t('setup.day' + i));

    return `<div class="page-head">
      <div><h1>${esc(t('nav.setup'))}</h1>
        <p class="muted small">${esc(t('setup.hint'))}</p></div>
    </div>

    <div class="card"><div class="card-body">
      <div class="wizard-steps">
        ${steps.map((label, i) => `<button class="wz-step ${i + 1 === step ? 'now' : i + 1 < step ? 'done' : ''}" data-action="setup-step" data-step="${i + 1}">
          <span class="wz-num">${i + 1}</span>${esc(label)}</button>`).join('')}
      </div>
    </div></div>

    ${step === 1 ? `<div class="card">
      <div class="card-head"><h2>${esc(t('setup.club'))}</h2></div>
      <div class="card-body stack">
        <div class="field"><label>${esc(t('setup.clubName'))}</label>
          <input class="input" value="${esc((d.org || {}).name || '')}" readonly></div>
        <p class="small muted">${esc(t('setup.clubLocked'))}</p>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="branch-name" placeholder="${esc(t('setup.branchName'))}">
          <input class="input" name="branch-phone" placeholder="${esc(t('setup.branchPhone'))}">
          <button class="btn btn-primary" data-action="setup-branch">${esc(t('setup.add'))}</button>
        </div>
        <div class="small muted">${esc(t('setup.branches'))}: ${branches.length ? esc(branches.map((b) => b.name).join(UI.listSep())) : esc(t('setup.none'))}</div>
        <button class="btn" data-action="setup-step" data-step="2">${esc(t('setup.next'))}</button>
      </div>
    </div>` : ''}

    ${step === 2 ? `<div class="card">
      <div class="card-head"><h2>${esc(t('setup.packages'))}</h2></div>
      <div class="card-body stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="pkg-name" placeholder="${esc(t('setup.pkgName'))}">
          <input class="input" type="number" min="1" name="pkg-sessions" placeholder="${esc(t('setup.pkgSessions'))}">
          <input class="input" type="number" min="0" name="pkg-price" placeholder="${esc(t('setup.pkgPrice'))}">
          <button class="btn btn-primary" data-action="setup-package">${esc(t('setup.add'))}</button>
        </div>
        <div class="small muted">${esc(t('setup.currentPackages'))}: ${packages.length ? esc(packages.map((p) => p.name).join(UI.listSep())) : esc(t('setup.none'))}</div>
        <div class="row" style="gap:8px">
          <button class="btn" data-action="setup-step" data-step="1">${esc(t('setup.back'))}</button>
          <button class="btn btn-primary" data-action="setup-step" data-step="3">${esc(t('setup.next'))}</button>
        </div>
      </div>
    </div>` : ''}

    ${step === 3 ? `<div class="card">
      <div class="card-head"><h2>${esc(t('setup.groups'))}</h2></div>
      <div class="card-body stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="grp-name" placeholder="${esc(t('setup.grpName'))}">
          <select class="select" name="grp-branch">${branches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select>
          <input class="input" type="number" min="1" name="grp-cap" placeholder="${esc(t('setup.grpCap'))}">
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <select class="select" name="grp-day">${days.map((label, i) => `<option value="${i}">${esc(label)}</option>`).join('')}</select>
          <input class="input" type="time" name="grp-start" value="16:00">
          <input class="input" type="time" name="grp-end" value="17:00">
          <button class="btn btn-primary" data-action="setup-group">${esc(t('setup.add'))}</button>
        </div>
        <div class="small muted">${esc(t('setup.currentGroups'))}: ${groups.length ? esc(groups.map((g) => g.name).join(UI.listSep())) : esc(t('setup.none'))}</div>
        <div class="row" style="gap:8px">
          <button class="btn" data-action="setup-step" data-step="2">${esc(t('setup.back'))}</button>
          <button class="btn btn-primary" data-action="setup-step" data-step="4">${esc(t('setup.next'))}</button>
        </div>
      </div>
    </div>` : ''}

    ${step === 4 ? `<div class="card">
      <div class="card-head"><h2>${esc(t('setup.team'))}</h2></div>
      <div class="card-body stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="invite-email" type="email" dir="ltr" placeholder="name@example.com">
          <select class="select" name="invite-role">
            <option value="manager">${esc(t('setup.roleManager'))}</option>
            <option value="coach">${esc(t('setup.roleCoach'))}</option>
          </select>
          <button class="btn btn-primary" data-action="setup-invite">${esc(t('setup.invite'))}</button>
        </div>
        <div class="small muted">${esc(t('setup.currentTeam'))}: ${members.length ? esc(members.map((m) => m.full_name || m.role).join(UI.listSep())) : esc(t('setup.none'))}</div>
        <div class="row" style="gap:8px">
          <button class="btn" data-action="setup-step" data-step="3">${esc(t('setup.back'))}</button>
          <button class="btn btn-primary" data-action="setup-step" data-step="0">${esc(t('setup.finish'))}</button>
        </div>
      </div>
    </div>` : ''}`;
  }

  return { invitesBlock, settings, assessment, coachHours, payroll, exportData, importSheet, setup, swimmers, swimmerProfile, packages, payments, team, portal, inbox, audit, reports, me };
})();
