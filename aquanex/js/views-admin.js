// AQUANEX — the six admin gaps: month close, alerts, skill evidence, branch
// comparison, coach absences, and the audit trail read by person.
const ViewsAdmin = (() => {
  const t = I18n.t;
  const esc = UI.esc;

  // ---------- 2) alerts: what needs a decision today, without looking for it ----------
  function alertsCard(d) {
    const a = d.alerts || {};
    const exp = a.expiring || [];
    const un = a.unpaid || [];
    if (!exp.length && !un.length) return '';
    const rowExp = (r) => `<div class="row between" style="gap:8px;align-items:center;padding:7px 0;border-top:1px solid var(--line,#1e2a3a)">
      <span><b>${esc(r.swimmer)}</b> <span class="small muted">${esc(r.group_name || '')}</span></span>
      <span class="badge badge-${Number(r.days_left) <= 7 || Number(r.sessions_left) <= 1 ? 'absent' : 'excused'}">
        ${Number(r.sessions_left) <= 2 ? esc(t('alerts.sessionsLeft', { n: UI.num(r.sessions_left) })) : esc(t('alerts.daysLeft', { n: UI.num(r.days_left) }))}
      </span></div>`;
    const rowUn = (r) => `<div class="row between" style="gap:8px;align-items:center;padding:7px 0;border-top:1px solid var(--line,#1e2a3a)">
      <span><b>${esc(r.swimmer)}</b> <span class="small muted">${esc(r.group_name || '')}</span></span>
      <span class="badge badge-absent">${esc(t('alerts.noPayment', { n: UI.num(r.sessions) }))}</span></div>`;

    return `<div class="card" id="alerts-card">
      <div class="card-head"><h2>${esc(t('alerts.title'))}</h2><div class="spacer"></div>
        <span class="badge">${UI.num(exp.length + un.length)}</span></div>
      <div class="card-body">
        <p class="small muted" style="margin:0 0 8px">${esc(t('alerts.hint'))}</p>
        <div class="row wrap" style="gap:18px;align-items:flex-start">
          <div style="flex:1;min-width:240px">
            <div class="between small" style="font-weight:600"><span>${esc(t('alerts.expiring'))}</span><span class="num">${UI.num(exp.length)}</span></div>
            ${exp.length ? exp.map(rowExp).join('') : `<p class="small muted">${esc(t('alerts.none'))}</p>`}
          </div>
          <div style="flex:1;min-width:240px">
            <div class="between small" style="font-weight:600"><span>${esc(t('alerts.unpaid'))}</span><span class="num">${UI.num(un.length)}</span></div>
            ${un.length ? un.map(rowUn).join('') : `<p class="small muted">${esc(t('alerts.none'))}</p>`}
          </div>
        </div>
      </div>
    </div>`;
  }

  // ---------- 3) the coach's daily ratings, beside the monthly decision ----------
  function skillEvidence(d) {
    const ev = (d.payload && d.payload.skill_evidence) || [];
    if (!ev.length) {
      return `<div class="card"><div class="card-head"><h2>${esc(t('assess.evidenceTitle'))}</h2></div>
        <div class="card-body"><p class="small muted" style="margin:0">${esc(t('assess.evidenceEmpty'))}</p></div></div>`;
    }
    const stars = (n) => '★'.repeat(Math.max(0, Math.min(5, Math.round(Number(n) || 0))));
    const arrow = (n) => (Number(n) > 0 ? '▲' : Number(n) < 0 ? '▼' : '•');
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('assess.evidenceTitle'))}</h2><div class="spacer"></div>
        <button class="btn btn-sm" data-action="assess-use-evidence">${esc(t('assess.useEvidence'))}</button></div>
      <div class="card-body" style="padding:0">
        <p class="small muted" style="margin:10px 14px 4px">${esc(t('assess.evidenceHint'))}</p>
        <table class="table"><thead><tr>
          <th>${esc(t('assess.skill'))}</th><th>${esc(t('assess.evidenceAvg'))}</th>
          <th>${esc(t('assess.evidenceCount'))}</th><th>${esc(t('assess.evidenceTrend'))}</th><th>${esc(t('assess.evidenceLast'))}</th>
        </tr></thead><tbody>${ev.map((r) => `<tr data-evidence="${esc(r.skill)}" data-avg="${esc(String(r.avg))}">
          <td>${esc(r.skill)}</td>
          <td><span class="stars-static" title="${esc(String(r.avg))}">${stars(r.avg)}</span> <span class="num small muted">${esc(String(r.avg))}</span></td>
          <td class="num">${UI.num(r.count)}</td>
          <td class="num">${arrow(r.trend)} ${esc(String(r.trend))}</td>
          <td class="num small">${esc(UI.date(r.last_on))}</td>
        </tr>`).join('')}</tbody></table>
      </div>
    </div>`;
  }

  // ---------- 1) month close ----------
  function closeMonth(d) {
    const s = d.summary || {};
    const coaches = s.coaches || [];
    const log = s.log || [];
    const closed = !!s.closed;
    const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const pending = Number(s.pending_hours || 0);

    return `<div class="page-head">
      <div><h1>${esc(t('nav.close'))}</h1><p class="muted small">${esc(t('close.hint'))}</p></div>
      <div class="spacer"></div>
      <input class="input" type="month" data-role="close-month" value="${esc(d.month || '')}" aria-label="${esc(t('close.month'))}">
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('close.state'))}</h2><div class="spacer"></div>
        <span class="badge badge-${closed ? 'absent' : 'present'}">${esc(closed ? t('close.isClosed') : t('close.isOpen'))}</span></div>
      <div class="card-body stack">
        <div class="row wrap" style="gap:22px">
          <div><div class="small muted">${esc(t('close.payroll'))}</div><div class="num" style="font-size:20px;font-weight:700">${esc(money(s.payroll_total))}</div></div>
          <div><div class="small muted">${esc(t('close.payments'))}</div><div class="num" style="font-size:20px;font-weight:700">${esc(money(s.payments_total))}</div>
            <div class="small muted">${esc(t('close.paymentsCount', { n: UI.num(s.payments_count || 0) }))}</div></div>
          <div><div class="small muted">${esc(t('close.pending'))}</div><div class="num" style="font-size:20px;font-weight:700">${UI.num(pending)}</div></div>
        </div>
        ${closed ? `<p class="small muted" style="margin:0">${esc(t('close.closedNote', { by: s.closed_by || '—', at: UI.date(s.closed_at) }))}</p>
          <div class="row wrap" style="gap:8px">
            <input class="input" name="reopen-reason" placeholder="${esc(t('close.reasonPlaceholder'))}" style="max-width:340px">
            <button class="btn btn-primary" data-action="reopen-period">${esc(t('close.reopen'))}</button>
          </div>
          <p class="small muted" style="margin:0">${esc(t('close.reopenRule'))}</p>`
        : `<div class="row wrap" style="gap:8px">
            <button class="btn btn-primary" data-action="close-period" ${pending ? 'disabled' : ''}>${esc(t('close.closeBtn'))}</button>
          </div>
          <p class="small muted" style="margin:0">${pending ? esc(t('close.pendingBlock')) : esc(t('close.closeRule'))}</p>`}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('close.payroll'))}</h2><div class="spacer"></div><span class="badge">${esc(d.month || '')}</span></div>
      <div class="card-body" style="padding:0">
        ${coaches.length ? `<table class="table"><thead><tr>
          <th>${esc(t('hours.coach'))}</th><th>${esc(t('payroll.days'))}</th><th>${esc(t('hours.hours'))}</th>
          <th>${esc(t('payroll.base'))}</th><th>${esc(t('close.absenceEffect'))}</th><th>${esc(t('payroll.total'))}</th>
        </tr></thead><tbody>${coaches.map((c) => `<tr>
          <td>${esc(c.name)}</td><td class="num">${UI.num(c.days)}</td><td class="num">${esc(String(c.hours))}</td>
          <td class="num">${esc(money(c.base))}</td>
          <td class="num small">${(Number(c.absent_hours) || Number(c.covered_hours)) ? `${esc(t('close.absentShort', { h: String(c.absent_hours || 0) }))} / ${esc(t('close.coveredShort', { h: String(c.covered_hours || 0) }))}` : '—'}</td>
          <td class="num"><b>${esc(money(c.total))}</b></td>
        </tr>`).join('')}</tbody></table>` : `<div class="empty"><p class="muted">${esc(t('payroll.none'))}</p></div>`}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>${esc(t('close.log'))}</h2></div>
      <div class="card-body" style="padding:0">
        ${log.length ? `<table class="table"><thead><tr><th>${esc(t('close.when'))}</th><th>${esc(t('close.what'))}</th><th>${esc(t('audit.who'))}</th><th>${esc(t('payroll.reason'))}</th></tr></thead>
          <tbody>${log.map((l) => `<tr>
            <td class="num small">${esc(UI.date(l.at))} ${esc(UI.time(UI.localClock(l.at)))}</td>
            <td><span class="badge badge-${l.action === 'close' ? 'absent' : 'present'}">${esc(t('close.act.' + l.action))}</span></td>
            <td class="small">${esc(l.by || '—')}</td>
            <td class="small">${esc(l.reason || '—')}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty"><p class="muted">${esc(t('close.noLog'))}</p></div>`}
      </div>
    </div>`;
  }

  // ---------- 4) branch against branch ----------
  function branchCompareCard(d) {
    const c = d.compare || {};
    const rows = c.branches || [];
    if (!rows.length) return '';
    const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
    const maxRev = Math.max(1, ...rows.map((r) => Number(r.revenue) || 0));
    const rate = (r) => (Number(r.attendance_total) ? Math.round((Number(r.attendance_present) / Number(r.attendance_total)) * 100) : 0);
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('reports.branchTitle'))}</h2><div class="spacer"></div>
        <span class="small muted">${esc(UI.date(c.from))} — ${esc(UI.date(c.to))}</span></div>
      <div class="card-body" style="padding:0">
        <p class="small muted" style="margin:10px 14px 4px">${esc(t('reports.branchHint'))}</p>
        <table class="table"><thead><tr>
          <th>${esc(t('reports.branch'))}</th><th>${esc(t('reports.branchSwimmers'))}</th><th>${esc(t('reports.branchSubs'))}</th>
          <th>${esc(t('reports.branchAttendance'))}</th><th>${esc(t('reports.branchRate'))}</th><th>${esc(t('reports.branchRevenue'))}</th>
        </tr></thead><tbody>${rows.map((r) => `<tr>
          <td><b>${esc(r.branch)}</b></td>
          <td class="num">${UI.num(r.swimmers)}</td>
          <td class="num">${UI.num(r.subscriptions)}</td>
          <td class="num">${UI.num(r.attendance_present)} / ${UI.num(r.attendance_total)}</td>
          <td class="num">${rate(r)}%</td>
          <td class="num"><b>${esc(money(r.revenue))}</b>
            <div style="height:6px;border-radius:4px;background:var(--line,#1e2a3a);margin-top:4px"><div style="height:6px;border-radius:4px;background:var(--accent,#2ec5b6);width:${Math.round((Number(r.revenue) / maxRev) * 100)}%"></div></div></td>
        </tr>`).join('')}</tbody></table>
      </div>
    </div>`;
  }

  // ---------- 5) a coach missed the session: who covered it, and the money ----------
  function absenceSection(d) {
    const rows = d.absences || [];
    const people = d.coaches || [];
    const groups = d.groups || [];
    const rep = (d.report && d.report.coaches) || [];
    const effect = rep.filter((c) => Number(c.absent_hours) || Number(c.covered_hours));
    const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('hours.absenceTitle'))}</h2></div>
      <div class="card-body stack">
        <p class="small muted" style="margin:0">${esc(t('hours.absenceHint'))}</p>
        <div class="row wrap" style="gap:8px">
          <select class="select" name="abs-group" aria-label="${esc(t('hours.group'))}">
            ${groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}
          </select>
          <input class="input" type="date" name="abs-date" value="${esc(d.today || '')}" aria-label="${esc(t('hours.date'))}">
          <select class="select" name="abs-absent" aria-label="${esc(t('hours.absent'))}">
            ${people.map((m) => `<option value="${esc(m.user_id)}">${esc(m.full_name || m.user_id)}</option>`).join('')}
          </select>
          <select class="select" name="abs-sub" aria-label="${esc(t('hours.substitute'))}">
            <option value="">${esc(t('hours.noSubstitute'))}</option>
            ${people.map((m) => `<option value="${esc(m.user_id)}">${esc(m.full_name || m.user_id)}</option>`).join('')}
          </select>
          <input class="input" type="number" min="0.5" max="12" step="0.5" name="abs-hours" value="1" style="max-width:90px" aria-label="${esc(t('hours.hours'))}">
          <input class="input" name="abs-reason" placeholder="${esc(t('hours.absenceReason'))}" style="max-width:220px">
          <button class="btn btn-primary" data-action="log-absence">${esc(t('hours.logAbsence'))}</button>
        </div>
        ${effect.length ? `<div class="row wrap small" style="gap:14px">
          ${effect.map((c) => `<span class="badge badge-neutral">${esc(c.name)}: ${esc(t('hours.absentShort', { h: String(c.absent_hours || 0) }))} · ${esc(t('hours.coveredShort', { h: String(c.covered_hours || 0) }))} · ${esc(t('hours.moneyShort', { v: money((Number(c.absence_deduction) || 0) * -1 + (Number(c.cover_credit) || 0)) }))}</span>`).join('')}
        </div>` : ''}
      </div>
      <div class="card-body" style="padding:0">
        ${rows.length ? `<table class="table"><thead><tr>
          <th>${esc(t('hours.date'))}</th><th>${esc(t('hours.group'))}</th><th>${esc(t('hours.absent'))}</th>
          <th>${esc(t('hours.substitute'))}</th><th>${esc(t('hours.hours'))}</th><th>${esc(t('payroll.reason'))}</th><th></th>
        </tr></thead><tbody>${rows.map((r) => `<tr>
          <td class="num">${esc(UI.date(r.session_date))}</td>
          <td>${esc(r.group_name)}</td>
          <td>${esc(r.absent_name)}</td>
          <td>${esc(r.substitute_name || '—')}</td>
          <td class="num">${esc(String(r.hours))}</td>
          <td class="small">${esc(r.reason || '')}</td>
          <td><button class="btn btn-sm" data-action="del-absence" data-id="${esc(r.id)}">${esc(t('common.delete'))}</button></td>
        </tr>`).join('')}</tbody></table>` : `<div class="empty"><p class="muted">${esc(t('hours.absenceNone'))}</p></div>`}
      </div>
    </div>`;
  }

  // ---------- 6) the audit trail by person ----------
  function auditWhoCard(d) {
    const rows = d.whoSummary || [];
    if (!rows.length) return '';
    const roleOf = (r) => (r.role ? t('roles.' + r.role) || r.role : t('audit.system'));
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('audit.whoTitle'))}</h2><div class="spacer"></div>
        <span class="small muted">${esc(t('audit.whoHint'))}</span></div>
      <div class="card-body" style="padding:0">
        <table class="table"><thead><tr>
          <th>${esc(t('audit.who'))}</th><th>${esc(t('team.role'))}</th><th>${esc(t('audit.whoTotal'))}</th><th>${esc(t('audit.whoTop'))}</th><th></th>
        </tr></thead><tbody>${rows.map((r) => `<tr>
          <td><b>${esc(r.name)}</b></td>
          <td class="small">${esc(roleOf(r))}</td>
          <td class="num">${UI.num(r.total)}</td>
          <td class="small">${Object.entries(r.top || {}).map(([a, n]) => `<span class="badge badge-neutral">${esc(t('audit.act.' + a) || a)} ${UI.num(n)}</span>`).join(' ')}</td>
          <td>${r.actor ? `<button class="btn btn-sm" data-action="audit-by-actor" data-actor="${esc(r.actor)}">${esc(t('audit.onlyThis'))}</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>
      </div>
    </div>`;
  }

  // ---------- expenses: what went out, so the month can show a net figure ----------
  function expenses(d) {
    const rows = d.expenses || [];
    const month = d.month || UI.localISO().slice(0, 7);
    const inMonth = rows.filter((r) => String(r.spent_on).startsWith(month));
    const total = inMonth.reduce((s, r) => s + Number(r.amount || 0), 0);
    const all = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
    return `
      <div class="section-title"><h1>${esc(t('expense.title'))}</h1><span class="muted">${esc(t('expense.subtitle'))}</span></div>
      <div class="row wrap" style="gap:10px;margin-bottom:10px;align-items:center">
        <button class="btn btn-primary" data-action="new-expense">${esc(t('expense.add'))}</button>
        <div class="spacer"></div>
        <span class="badge badge-neutral">${esc(t('expense.monthTotal', { n: UI.money(total) }))}</span>
        <span class="badge">${esc(t('expense.allTotal', { n: UI.money(all) }))}</span>
      </div>
      <div class="card">
        <div class="card-head"><h2>${esc(UI.monthYear(month + '-01'))}</h2><div class="spacer"></div>
          <span class="badge">${esc(UI.count(inMonth.length, 'payments'))}</span></div>
        <div class="card-body">
          ${inMonth.length ? `<div class="table-wrap"><table class="table"><thead><tr>
            <th>${esc(t('expense.date'))}</th>
            <th>${esc(t('expense.category'))}</th>
            <th>${esc(t('expense.note'))}</th>
            <th class="num">${esc(t('expense.amount'))}</th>
            <th></th></tr></thead><tbody>
            ${inMonth.map((r) => `<tr>
              <td class="num">${esc(UI.date(r.spent_on))}</td>
              <td>${esc(t('expense.cat.' + (r.category || 'other')))}</td>
              <td>${esc(r.note || '—')}</td>
              <td class="num">${esc(UI.money(r.amount))} ${esc(t('common.egp'))}</td>
              <td class="num"><button class="btn btn-sm btn-ghost" data-action="delete-expense" data-id="${esc(r.id)}" aria-label="${esc(t('common.remove'))}">✕</button></td>
            </tr>`).join('')}</tbody></table></div>`
            : `<div class="empty"><h3>${esc(t('expense.empty'))}</h3><p class="muted">${esc(t('expense.emptyHint'))}</p></div>`}
        </div>
      </div>`;
  }

  return { alertsCard, skillEvidence, closeMonth, branchCompareCard, absenceSection, auditWhoCard, expenses };
})();
