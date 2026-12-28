// AQUANEX — renewals: the subscriptions that need a new period, and one button.
//
// The office picks rows (all of them, or one family's), may change the amount on any
// row before confirming, and reads afterwards what happened to each one.

const ViewsRenewals = (() => {
  const t = (k, v) => I18n.t(k, v);
  const esc = UI.esc;
  const money = (n) => `${UI.money(n)} ${t('common.egp')}`;
  const picked = new Map();   // subscriptionId -> amount typed for that row

  function defaultAmount(row) { return String(row.price); }

  function isPicked(row) { return picked.has(row.subscriptionId); }
  function amountOf(row) { return isPicked(row) ? picked.get(row.subscriptionId) : defaultAmount(row); }

  function selectedTotal(rows) {
    return rows.filter(isPicked).reduce((s, r) => s + Number(amountOf(r) || 0), 0);
  }

  function badge(row) {
    if (Number(row.left) === 0) return `<span class="badge badge-absent">${esc(t('renew.out'))}</span>`;
    if (row.overdue) return `<span class="badge badge-absent">${esc(t('renew.overdue'))}</span>`;
    return `<span class="badge badge-excused">${esc(t('renew.soon'))}</span>`;
  }

  function toolbar(d) {
    const n = d.rows.filter(isPicked).length;
    return `<div class="card"><div class="card-body" style="padding:14px 16px">
      <div class="row wrap" style="gap:10px;align-items:center">
        <button class="btn btn-sm" data-renew="all">${esc(t('renew.selectAll'))}</button>
        <button class="btn btn-sm btn-ghost" data-renew="none">${esc(t('renew.selectNone'))}</button>
        <div class="spacer"></div>
        <span class="badge badge-neutral" data-renew="count">${esc(t('renew.picked', { n: UI.num(n) }))}</span>
        <span class="badge" data-renew="sum">${esc(t('renew.total', { v: money(selectedTotal(d.rows)) }))}</span>
        <button class="btn btn-primary" data-renew="go" ${n ? '' : 'disabled'}>${esc(t('renew.go'))}</button>
      </div>
      <p class="small muted" style="margin:8px 0 0">${esc(t('renew.hint'))}</p>
    </div></div>`;
  }

  function rowActions(row) {
    return `<input class="input" type="number" min="0" step="0.01" dir="ltr"
      data-renew="amount" data-id="${esc(row.subscriptionId)}"
      value="${esc(amountOf(row))}" style="max-width:110px" aria-label="${esc(t('renew.amount'))}">`;
  }

  function list(d) {
    const rows = d.rows || [];
    if (!rows.length) {
      return `<div class="card"><div class="empty"><h3>${esc(t('renew.none'))}</h3>
        <p class="muted small">${esc(t('renew.noneHint'))}</p></div></div>`;
    }
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('renew.listTitle'))}</h2><div class="spacer"></div>
        <span class="badge badge-neutral">${UI.count(rows.length, 'subs')}</span></div>
      <div class="card-body" style="padding:0">
        <div class="table-wrap"><table class="table">
          <thead><tr>
            <th style="width:36px"></th>
            <th>${esc(t('renew.swimmer'))}</th>
            <th>${esc(t('renew.package'))}</th>
            <th>${esc(t('renew.endsOn'))}</th>
            <th class="num">${esc(t('renew.left'))}</th>
            <th>${esc(t('renew.state'))}</th>
            <th class="num">${esc(t('renew.amount'))}</th>
          </tr></thead>
          <tbody>${rows.map((r) => `<tr>
            <td><input type="checkbox" data-renew="pick" data-id="${esc(r.subscriptionId)}" ${isPicked(r) ? 'checked' : ''} aria-label="${esc(t('renew.pick'))}"></td>
            <td><b>${esc(r.swimmerName)}</b>${r.guardian ? `<div class="small muted">${esc(r.guardian)}</div>` : ''}</td>
            <td>${esc(r.packageName)} <span class="small muted">×${UI.num(r.sessionsTotal)}</span></td>
            <td class="num small">${esc(UI.date(r.endsOn))}</td>
            <td class="num">${UI.num(r.left)}</td>
            <td>${badge(r)}</td>
            <td class="num">${rowActions(r)}</td>
          </tr>`).join('')}</tbody></table></div>
        <div class="mobile-list">
          ${rows.map((r) => `<div class="ml-row">
            <div class="row" style="gap:10px;align-items:flex-start">
              <input type="checkbox" data-renew="pick" data-id="${esc(r.subscriptionId)}" ${isPicked(r) ? 'checked' : ''} aria-label="${esc(t('renew.pick'))}" style="margin-top:4px">
              <div style="flex:1;min-width:0">
                <div class="between" style="gap:8px"><b>${esc(r.swimmerName)}</b>${badge(r)}</div>
                <div class="small muted">${esc(r.packageName)} · ${esc(t('renew.leftShort', { n: UI.num(r.left) }))} · ${esc(UI.date(r.endsOn))}</div>
                <div style="margin-top:6px">${rowActions(r)}</div>
              </div>
            </div>
          </div>`).join('')}
        </div>
      </div>
    </div>`;
  }

  function historyCard(d) {
    const rows = d.history || [];
    if (!rows.length) return '';
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('renew.history'))}</h2><div class="spacer"></div>
        <span class="badge badge-neutral">${UI.count(rows.length, 'rows')}</span></div>
      <div class="card-body" style="padding:0">
        <div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(t('common.date'))}</th><th>${esc(t('renew.swimmer'))}</th>
            <th>${esc(t('common.status'))}</th><th class="num">${esc(t('renew.amount'))}</th>
            <th>${esc(t('renew.why'))}</th>
          </tr></thead><tbody>${rows.map((r) => `<tr>
            <td class="num small">${esc(UI.date(r.at))} ${esc(UI.time(UI.localClock(r.at)))}</td>
            <td>${esc((r.swimmers && r.swimmers.full_name) || '—')}</td>
            <td>${r.status === 'renewed'
              ? `<span class="badge badge-present">${esc(t('renew.ok'))}</span>`
              : `<span class="badge badge-absent">${esc(t('renew.failed'))}</span>`}</td>
            <td class="num">${r.amount == null ? '—' : esc(money(r.amount))}</td>
            <td class="small">${esc(r.reason ? t('renew.reason.' + r.reason) || r.reason : '')}</td>
          </tr>`).join('')}</tbody></table></div>
        <div class="mobile-list">
          ${rows.map((r) => `<div class="ml-row">
            <div class="between" style="gap:8px"><b>${esc((r.swimmers && r.swimmers.full_name) || '—')}</b>
              <span class="badge ${r.status === 'renewed' ? 'badge-present' : 'badge-absent'}">${esc(r.status === 'renewed' ? t('renew.ok') : t('renew.failed'))}</span></div>
            <div class="small muted">${esc(UI.date(r.at))}${r.amount != null ? ' · ' + esc(money(r.amount)) : ''}${r.reason ? ' · ' + esc(t('renew.reason.' + r.reason) || r.reason) : ''}</div>
          </div>`).join('')}
        </div>
      </div>
    </div>`;
  }

  function page(d) {
    const n = (d.rows || []).filter(isPicked).length;
    return `<div class="between wrap">
        <div class="section-title"><h1>${esc(t('renew.title'))}</h1>
          <span class="muted">${esc(t('renew.subtitle', { n: UI.num((d.rows || []).length) }))}</span></div>
        <div class="row wrap">
          <select class="select" data-renew="window" aria-label="${esc(t('renew.window'))}">
            <option value="7" ${Number(d.within) === 7 ? 'selected' : ''}>${esc(t('renew.win7'))}</option>
            <option value="30" ${Number(d.within) === 30 ? 'selected' : ''}>${esc(t('renew.win30'))}</option>
          </select>
        </div>
      </div>
      ${toolbar(d)}
      ${list(d)}
      ${historyCard(d)}
      ${n ? '' : ''}`;
  }

  function resultModal(res, rows) {
    const byId = {};
    for (const r of rows) byId[r.subscriptionId] = r;
    const items = res.items || [];
    UI.openModal({
      title: t('renew.resultTitle'),
      body: `<div class="stack">
        <div class="row wrap" style="gap:14px">
          <span class="badge badge-present">${esc(t('renew.okCount', { n: UI.num(res.renewed || 0) }))}</span>
          <span class="badge badge-absent">${esc(t('renew.failCount', { n: UI.num(res.failed || 0) }))}</span>
          <span class="badge badge-neutral">${esc(t('renew.total', { v: money(res.total || 0) }))}</span>
        </div>
        ${items.length ? `<div class="table-wrap"><table class="table"><tbody>
          ${items.map((i) => `<tr>
            <td>${esc((byId[i.subscription_id] || {}).swimmerName || '—')}</td>
            <td>${i.status === 'renewed'
              ? `<span class="badge badge-present">${esc(t('renew.ok'))}</span>`
              : `<span class="badge badge-absent">${esc(t('renew.failed'))}</span>`}</td>
            <td class="small">${esc(i.status === 'renewed' ? money(i.amount) : (t('renew.reason.' + i.reason) || i.reason || ''))}</td>
          </tr>`).join('')}
        </tbody></table></div>` : ''}
      </div>`,
      confirmLabel: t('common.close'),
      onConfirm: async () => { UI.closeModal(); App.route(); },
    });
  }

  // a tick must not repaint the page: the row stays where the finger is and only the bar moves
  function sync(view, rows) {
    const n = rows.filter(isPicked).length;
    view.querySelectorAll('[data-renew="count"]').forEach((el) => { el.textContent = t('renew.picked', { n: UI.num(n) }); });
    view.querySelectorAll('[data-renew="sum"]').forEach((el) => { el.textContent = t('renew.total', { v: money(selectedTotal(rows)) }); });
    view.querySelectorAll('[data-renew="go"]').forEach((el) => { el.disabled = !n; });
    view.querySelectorAll('[data-renew="pick"]').forEach((el) => { el.checked = picked.has(el.dataset.id); });
  }

  function bind(view, d) {
    const rows = d.rows || [];
    const byId = {};
    for (const r of rows) byId[r.subscriptionId] = r;

    view.querySelectorAll('[data-renew="pick"]').forEach((el) => {
      el.addEventListener('change', () => {
        const id = el.dataset.id;
        if (el.checked) picked.set(id, picked.has(id) ? picked.get(id) : defaultAmount(byId[id] || { price: 0 }));
        else picked.delete(id);
        sync(view, rows);
      });
    });

    view.querySelectorAll('[data-renew="amount"]').forEach((el) => {
      el.addEventListener('change', () => {
        const id = el.dataset.id;
        if (!picked.has(id)) return;                 // an amount only counts on a picked row
        picked.set(id, el.value);
        sync(view, rows);
      });
    });

    const all = view.querySelector('[data-renew="all"]');
    if (all) all.addEventListener('click', () => {
      rows.forEach((r) => picked.set(r.subscriptionId, picked.has(r.subscriptionId) ? picked.get(r.subscriptionId) : defaultAmount(r)));
      sync(view, rows);
    });
    const none = view.querySelector('[data-renew="none"]');
    if (none) none.addEventListener('click', () => { picked.clear(); sync(view, rows); });

    const win = view.querySelector('[data-renew="window"]');
    if (win) win.addEventListener('change', () => { API.state.renewWithin = Number(win.value) || 7; App.route(); });

    const go = view.querySelector('[data-renew="go"]');
    if (go) go.addEventListener('click', async () => {
      const chosen = rows.filter(isPicked);
      if (!chosen.length) return;
      const total = selectedTotal(rows);
      UI.openModal({
        title: t('renew.confirmTitle'),
        body: `<div class="stack">
          <p style="margin:0">${esc(t('renew.confirmBody', { n: UI.num(chosen.length), v: money(total) }))}</p>
          <div class="table-wrap"><table class="table"><tbody>
            ${chosen.map((r) => `<tr><td>${esc(r.swimmerName)}</td><td class="small muted">${esc(r.packageName)}</td>
              <td class="num">${esc(money(amountOf(r)))}</td></tr>`).join('')}
          </tbody></table></div>
          <div class="row" style="gap:8px;align-items:center">
            <label class="small muted" for="renew-method">${esc(t('payments.method'))}</label>
            <select class="select" id="renew-method" data-renew-method style="max-width:170px">
              <option value="cash">${esc(t('payments.cash'))}</option>
              <option value="transfer">${esc(t('payments.transfer'))}</option>
            </select>
          </div>
          <p class="small muted" style="margin:0">${esc(t('renew.confirmNote'))}</p>
        </div>`,
        confirmLabel: t('renew.confirm'),
        onConfirm: async (root) => {
          root.querySelectorAll('[data-confirm]').forEach((b) => { b.disabled = true; });
          // the payment is recorded in this same step, so the office picks how the family paid
          const methodEl = root.querySelector('[data-renew-method]');
          const method = (methodEl && methodEl.value) || 'cash';
          const res = await RenewalsAPI.renew(chosen.map((r) => ({
            subscriptionId: r.subscriptionId,
            amount: amountOf(r),
            startsOn: null,
            method,
          })));
          picked.clear();
          UI.closeModal();
          resultModal(res, chosen);
          UI.toast(t('renew.done', { ok: UI.num(res.renewed || 0), fail: UI.num(res.failed || 0) }),
            res.failed ? 'error' : 'ok');
        },
      });
    });
  }

  return { page, bind, picked };
})();
