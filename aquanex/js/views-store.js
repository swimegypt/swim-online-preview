// AQUANEX — the store screen.
//
// One page, two readers. The office sees the shelf, sells from it, and reads the two
// logs that explain it: what was sold, and every move of the count. A family sees the
// same products and prices, read-only: the money is taken at reception, not here.

const ViewsStore = (() => {
  const t = (k, v) => I18n.t(k, v);
  const esc = UI.esc;
  const money = (n) => `${UI.money(n)} ${t('common.egp')}`;
  const manage = () => API.canManage();

  // the club's own name in the language the page is read in
  function label(p) {
    const en = I18n.locale() === 'en';
    if (en && p.name_en) return p.name_en;
    return p.name || '';
  }

  // a product needs no upload: a link if the club has a photo, otherwise its own letter
  function thumb(p) {
    const box = 'width:40px;height:40px;border-radius:10px;flex:0 0 auto;border:1px solid var(--line);background:var(--surface-2)';
    if (p.image_url) {
      return `<img src="${esc(p.image_url)}" alt="" loading="lazy"
        style="${box};object-fit:cover" onerror="this.style.display='none'">`;
    }
    return `<span aria-hidden="true" style="${box};display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:var(--muted)">${esc((p.name || '?').trim().charAt(0))}</span>`;
  }

  function stockBadge(p) {
    const n = Number(p.stock) || 0;
    if (n === 0) return `<span class="badge badge-absent">${esc(t('store.out'))}</span>`;
    if (n <= Number(p.low_stock_at || 0)) return `<span class="badge badge-excused">${esc(t('store.low'))}</span>`;
    return `<span class="badge badge-present">${esc(t('store.inStock'))}</span>`;
  }

  function stateBadge(p) {
    return p.is_active
      ? `<span class="badge badge-neutral">${esc(t('store.active'))}</span>`
      : `<span class="badge">${esc(t('store.archived'))}</span>`;
  }

  function stat(labelText, value, hint) {
    return `<div class="card"><div class="card-body" style="padding:16px">
      <div class="small muted">${esc(labelText)}</div>
      <div class="num" style="font-size:22px;font-weight:800;line-height:1.35">${value}</div>
      ${hint ? `<div class="small muted">${esc(hint)}</div>` : ''}
    </div></div>`;
  }

  // ---------- the four numbers that say how the shelf is doing ----------
  function stats(d) {
    const active = (d.products || []).filter((p) => p.is_active);
    const value = active.reduce((s, p) => s + Number(p.price || 0) * Number(p.stock || 0), 0);
    const month = UI.localMonth();
    const monthSales = (d.sales || [])
      .filter((s) => String(s.sold_on).startsWith(month))
      .reduce((s, x) => s + Number(x.total || 0), 0);
    const low = active.filter((p) => Number(p.stock) <= Number(p.low_stock_at || 0));
    const out = low.filter((p) => Number(p.stock) === 0);
    return `<div class="grid grid-4">
      ${stat(t('store.statProducts'), UI.num(active.length), t('store.statProductsHint'))}
      ${stat(t('store.statValue'), money(value), t('store.statValueHint'))}
      ${stat(t('store.statMonth'), money(monthSales), UI.monthYear(month + '-01'))}
      ${stat(t('store.statLow'), UI.num(low.length), out.length ? t('store.statOut', { n: UI.num(out.length) }) : t('store.statLowHint'))}
    </div>`;
  }

  // ---------- what is about to run out, said once and at the top ----------
  function lowCard(d) {
    const low = (d.products || []).filter((p) => p.is_active && Number(p.stock) <= Number(p.low_stock_at || 0));
    if (!low.length) return '';
    return `<div class="card" id="store-low">
      <div class="card-head"><h2>${esc(t('store.lowTitle'))}</h2><div class="spacer"></div>
        <span class="badge badge-excused">${UI.num(low.length)}</span></div>
      <div class="card-body" style="padding:0">
        <p class="small muted" style="margin:10px 14px 6px">${esc(t('store.lowHint'))}</p>
        <div class="table-wrap"><table class="table"><tbody>
          ${low.map((p) => `<tr>
            <td><div class="row" style="gap:10px;align-items:center">${thumb(p)}<b>${esc(label(p))}</b></div></td>
            <td class="num">${UI.num(p.stock)}</td>
            <td>${stockBadge(p)}</td>
            <td class="num">${manage() ? `<button class="btn btn-sm" data-store="stock" data-id="${esc(p.id)}">${esc(t('store.restock'))}</button>` : ''}</td>
          </tr>`).join('')}
        </tbody></table></div>
        <div class="mobile-list">
          ${low.map((p) => `<div class="ml-row">
            <div class="between" style="gap:8px;align-items:center"><b>${esc(label(p))}</b>${stockBadge(p)}</div>
            <div class="small muted">${esc(t('store.stock'))}: ${UI.num(p.stock)}</div>
            ${manage() ? `<button class="btn btn-sm" data-store="stock" data-id="${esc(p.id)}" style="margin-top:6px">${esc(t('store.restock'))}</button>` : ''}
          </div>`).join('')}
        </div>
      </div>
    </div>`;
  }

  // ---------- the shelf ----------
  function productsCard(d) {
    const rows = d.products || [];
    const can = manage();
    if (!rows.length) {
      return `<div class="card"><div class="empty">
        <h3>${esc(t('store.noProducts'))}</h3><p class="muted small">${esc(t('store.noProductsHint'))}</p>
        ${can ? `<button class="btn btn-primary" data-store="new-product" style="margin-top:10px">${esc(t('store.newProduct'))}</button>` : ''}
      </div></div>`;
    }
    return `<div class="card">
      <div class="card-head"><h2>${esc(t('store.productsTitle'))}</h2><div class="spacer"></div>
        <span class="badge badge-neutral">${UI.num(rows.filter((p) => p.is_active).length)}</span></div>
      <div class="card-body" style="padding:0">
        <div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(t('store.product'))}</th>
            <th class="num">${esc(t('store.price'))}</th>
            <th class="num">${esc(t('store.stock'))}</th>
            <th>${esc(t('store.status'))}</th>
            <th class="num">${esc(t('common.actions'))}</th>
          </tr></thead>
          <tbody>${rows.map((p) => `<tr>
            <td><div class="row" style="gap:10px;align-items:center">${thumb(p)}
              <div><b>${esc(label(p))}</b>
                ${I18n.locale() !== 'en' && p.name_en ? `<div class="small muted">${esc(p.name_en)}</div>` : ''}
                ${!p.is_active ? `<div class="small muted">${esc(t('store.archivedHint'))}</div>` : ''}</div>
            </div></td>
            <td class="num">${esc(money(p.price))}</td>
            <td class="num">${UI.num(p.stock)}</td>
            <td>${stateBadge(p)} ${stockBadge(p)}</td>
            <td class="num">${can ? actions(p) : ''}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div class="mobile-list">
          ${rows.map((p) => `<div class="ml-row">
            <div class="row" style="gap:10px;align-items:center">${thumb(p)}
              <div style="flex:1;min-width:0"><b>${esc(label(p))}</b>
                <div class="small muted">${esc(money(p.price))} · ${esc(t('store.stock'))}: ${UI.num(p.stock)}</div></div>
              <div>${stateBadge(p)}</div>
            </div>
            <div class="row wrap" style="gap:6px;margin-top:8px">${stockBadge(p)}${can ? actions(p, true) : ''}</div>
          </div>`).join('')}
        </div>
      </div>
    </div>`;
  }

  function actions(p, small) {
    const cls = small ? 'btn btn-sm' : 'btn btn-sm btn-ghost';
    const sell = p.is_active && Number(p.stock) > 0
      ? `<button class="${small ? 'btn btn-sm btn-primary' : 'btn btn-sm'}" data-store="sell-one" data-id="${esc(p.id)}">${esc(t('store.sell'))}</button>`
      : '';
    return `${sell}
      <button class="${cls}" data-store="stock" data-id="${esc(p.id)}">${esc(t('store.moveStock'))}</button>
      <button class="${cls}" data-store="edit" data-id="${esc(p.id)}">${esc(t('common.edit'))}</button>
      <button class="${cls}" data-store="archive" data-id="${esc(p.id)}" data-to="${p.is_active ? '0' : '1'}">
        ${esc(p.is_active ? t('common.archive') : t('common.restore'))}</button>`;
  }

  // ---------- what was sold ----------
  function salesCard(d) {
    const rows = d.sales || [];
    const buyer = (s) => {
      const swimmer = s.swimmers && s.swimmers.full_name;
      const member = s.org_members && s.org_members.full_name;
      return swimmer || member || t('store.walkIn');
    };
    return `<div class="card" id="store-sales">
      <div class="card-head"><h2>${esc(t('store.salesTitle'))}</h2><div class="spacer"></div>
        <span class="badge badge-neutral">${UI.count(rows.length, 'rows')}</span></div>
      <div class="card-body" style="padding:0">
        ${rows.length ? `<div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(t('common.date'))}</th>
            <th>${esc(t('store.product'))}</th>
            <th class="num">${esc(t('store.total'))}</th>
            <th>${esc(t('store.method'))}</th>
            <th>${esc(t('store.buyer'))}</th>
            <th>${esc(t('store.invoice'))}</th>
          </tr></thead>
          <tbody>${rows.map((s) => `<tr>
            <td class="num">${esc(UI.date(s.sold_on))}</td>
            <td><b>${esc(s.product_name)}</b> <span class="small muted">×${UI.num(s.qty)}</span>
              ${s.note ? `<div class="small muted">${esc(s.note)}</div>` : ''}</td>
            <td class="num">${esc(money(s.total))}</td>
            <td>${esc(t('payments.' + s.method))}</td>
            <td class="small">${esc(buyer(s))}</td>
            <td class="small num">${esc((s.payments && s.payments.invoice_no) || '—')}</td>
          </tr>`).join('')}</tbody></table></div>
          <div class="mobile-list">
            ${rows.map((s) => `<div class="ml-row">
              <div class="between" style="gap:8px"><b>${esc(s.product_name)} ×${UI.num(s.qty)}</b>
                <span class="num"><b>${esc(money(s.total))}</b></span></div>
              <div class="small muted">${esc(UI.date(s.sold_on))} · ${esc(t('payments.' + s.method))} · ${esc(buyer(s))}</div>
            </div>`).join('')}
          </div>`
        : `<div class="empty"><h3>${esc(t('store.noSales'))}</h3><p class="muted small">${esc(t('store.noSalesHint'))}</p></div>`}
      </div>
    </div>`;
  }

  // ---------- every move of the count, so the number can be explained ----------
  function movesCard(d) {
    const rows = d.moves || [];
    const who = (m) => (d.people && d.people[m.actor]) || '';
    const kindBadge = (k) => {
      const cls = k === 'in' ? 'present' : k === 'out' ? 'absent' : 'excused';
      return `<span class="badge badge-${cls}">${esc(t('store.kind.' + k))}</span>`;
    };
    return `<div class="card" id="store-moves">
      <div class="card-head"><h2>${esc(t('store.movesTitle'))}</h2><div class="spacer"></div>
        <span class="badge badge-neutral">${UI.count(rows.length, 'rows')}</span></div>
      <div class="card-body" style="padding:0">
        ${rows.length ? `<div class="table-wrap"><table class="table">
          <thead><tr>
            <th>${esc(t('common.date'))}</th>
            <th>${esc(t('store.product'))}</th>
            <th>${esc(t('store.moveKind'))}</th>
            <th class="num">${esc(t('store.qty'))}</th>
            <th class="num">${esc(t('store.stockAfter'))}</th>
            <th>${esc(t('payments.recordedBy'))}</th>
          </tr></thead>
          <tbody>${rows.map((m) => `<tr>
            <td class="num small">${esc(UI.date(m.at))} ${esc(UI.time(UI.localClock(m.at)))}</td>
            <td>${esc((m.products && (I18n.locale() === 'en' ? (m.products.name_en || m.products.name) : m.products.name)) || '—')}
              ${m.note ? `<div class="small muted">${esc(m.note)}</div>` : ''}</td>
            <td>${kindBadge(m.kind)}</td>
            <td class="num">${Number(m.qty) > 0 ? '+' : ''}${UI.num(m.qty)}</td>
            <td class="num">${UI.num(m.stock_after)}</td>
            <td class="small">${esc(who(m) || '—')}</td>
          </tr>`).join('')}</tbody></table></div>
          <div class="mobile-list">
            ${rows.map((m) => `<div class="ml-row">
              <div class="between" style="gap:8px"><b>${esc((m.products && m.products.name) || '—')}</b>${kindBadge(m.kind)}</div>
              <div class="small muted">${esc(UI.date(m.at))} · ${Number(m.qty) > 0 ? '+' : ''}${UI.num(m.qty)} → ${UI.num(m.stock_after)}</div>
              ${m.note ? `<div class="small muted">${esc(m.note)}</div>` : ''}
            </div>`).join('')}
          </div>`
        : `<div class="empty"><h3>${esc(t('store.noMoves'))}</h3><p class="muted small">${esc(t('store.noMovesHint'))}</p></div>`}
      </div>
    </div>`;
  }

  // ---------- the family's side: prices, no buttons ----------
  function familyPage(d) {
    const rows = (d.products || []).filter((p) => p.is_active);
    return `<div class="section-title"><h1>${esc(t('store.title'))}</h1>
        <span class="muted">${esc(t('store.parentHint'))}</span></div>
      ${rows.length ? `<div class="grid grid-3">${rows.map((p) => `<div class="card">
        <div class="card-body" style="padding:16px">
          <div class="row" style="gap:12px;align-items:center">
            ${thumb(p)}
            <div style="flex:1;min-width:0">
              <div><b>${esc(label(p))}</b></div>
              <div class="small muted">${I18n.locale() !== 'en' && p.name_en ? esc(p.name_en) : ''}</div>
            </div>
          </div>
          <div class="between" style="margin-top:12px;align-items:center">
            <span class="num" style="font-weight:800;font-size:18px">${esc(money(p.price))}</span>
            ${Number(p.stock) > 0
              ? `<span class="badge badge-present">${esc(t('store.available'))}</span>`
              : `<span class="badge badge-absent">${esc(t('store.unavailable'))}</span>`}
          </div>
        </div>
      </div>`).join('')}</div>`
      : `<div class="card"><div class="empty"><h3>${esc(t('store.noProducts'))}</h3>
          <p class="muted small">${esc(t('store.noProductsParent'))}</p></div></div>`}`;
  }

  // ---------- the office's page ----------
  function page(d) {
    if (!API.isStaff()) return familyPage(d);
    const can = manage();
    return `<div class="between wrap">
        <div class="section-title"><h1>${esc(t('store.title'))}</h1>
          <span class="muted">${esc(can ? t('store.subtitle') : t('store.subtitleReadOnly'))}</span></div>
        <div class="row wrap">
          ${can ? `<button class="btn btn-primary" data-store="sell">${esc(t('store.sell'))}</button>
                   <button class="btn" data-store="new-product">+ ${esc(t('store.newProduct'))}</button>` : ''}
        </div>
      </div>
      ${can ? stats(d) : ''}
      ${can ? lowCard(d) : ''}
      ${productsCard(d)}
      ${can ? salesCard(d) : ''}
      ${can ? movesCard(d) : ''}`;
  }

  // ---------- dialogs ----------
  function productModal(existing) {
    const p = existing || {};
    UI.openModal({
      title: existing ? t('store.editProduct') : t('store.newProduct'),
      body: `<div class="stack">
        <div class="field"><label>${esc(t('store.nameAr'))}</label>
          <input class="input" name="name" dir="auto" value="${esc(p.name || '')}" required></div>
        <div class="field"><label>${esc(t('store.nameEn'))} <span class="small muted">(${esc(t('common.optional'))})</span></label>
          <input class="input" name="name_en" dir="ltr" value="${esc(p.name_en || '')}"></div>
        <div class="row wrap" style="gap:12px">
          <div class="field" style="flex:1;min-width:120px"><label>${esc(t('store.price'))}</label>
            <input class="input" name="price" type="number" min="0" step="0.01" dir="ltr" value="${p.price != null ? esc(String(p.price)) : ''}"></div>
          ${existing ? '' : `<div class="field" style="flex:1;min-width:120px"><label>${esc(t('store.openStock'))}</label>
            <input class="input" name="stock" type="number" min="0" step="1" dir="ltr" value="${p.stock != null ? esc(String(p.stock)) : '0'}"></div>`}
          <div class="field" style="flex:1;min-width:120px"><label>${esc(t('store.lowAt'))}</label>
            <input class="input" name="low_stock_at" type="number" min="0" step="1" dir="ltr" value="${p.low_stock_at != null ? esc(String(p.low_stock_at)) : '3'}"></div>
        </div>
        <div class="field"><label>${esc(t('store.imageUrl'))} <span class="small muted">(${esc(t('common.optional'))})</span></label>
          <input class="input" name="image_url" dir="ltr" placeholder="https://…" value="${esc(p.image_url || '')}"></div>
        ${existing ? `<p class="small muted" style="margin:0">${esc(t('store.stockHint'))}</p>` : ''}
      </div>`,
      confirmLabel: t('common.save'),
      onConfirm: async (root) => {
        const name = ((root.querySelector('[name=name]') || {}).value || '').trim();
        const price = Number((root.querySelector('[name=price]') || {}).value || 0);
        const lowAt = Number((root.querySelector('[name=low_stock_at]') || {}).value || 0);
        const stock = Number((root.querySelector('[name=stock]') || {}).value || 0);
        const payload = {
          name,
          name_en: ((root.querySelector('[name=name_en]') || {}).value || '').trim() || null,
          image_url: ((root.querySelector('[name=image_url]') || {}).value || '').trim() || null,
          price,
          low_stock_at: Number.isFinite(lowAt) ? lowAt : 3,
        };
        if (!name) { UI.toast(t('store.needName'), 'error'); return; }
        if (!(price >= 0)) { UI.toast(t('store.needPrice'), 'error'); return; }
        if (existing) await StoreAPI.updateProduct(existing.id, payload);
        else await StoreAPI.addProduct({ ...payload, stock: Number.isFinite(stock) && stock > 0 ? stock : 0 });
        UI.closeModal();
        UI.toast(t('common.saved'));
        App.route();
      },
    });
  }

  function sellModal(d, presetId) {
    const options = (d.products || []).filter((p) => p.is_active && Number(p.stock) > 0);
    if (!options.length) { UI.toast(t('store.needStockFirst'), 'error'); return; }
    const first = presetId && options.some((p) => p.id === presetId) ? presetId : options[0].id;
    const swimmers = d.swimmers || [];
    UI.openModal({
      title: t('store.sell'),
      body: `<div class="stack">
        <div class="field"><label>${esc(t('store.product'))}</label>
          <select class="select" name="product">
            ${options.map((p) => `<option value="${esc(p.id)}" ${p.id === first ? 'selected' : ''}>
              ${esc(label(p))} — ${esc(UI.money(p.price))} (${UI.num(p.stock)})</option>`).join('')}
          </select></div>
        <div class="row wrap" style="gap:12px">
          <div class="field" style="flex:1;min-width:110px"><label>${esc(t('store.qty'))}</label>
            <input class="input" name="qty" type="number" min="1" step="1" dir="ltr" value="1"></div>
          <div class="field" style="flex:1;min-width:140px"><label>${esc(t('store.method'))}</label>
            <select class="select" name="method">
              <option value="cash">${esc(t('payments.cash'))}</option>
              <option value="transfer">${esc(t('payments.transfer'))}</option>
            </select></div>
          <div class="field" style="flex:1;min-width:150px"><label>${esc(t('store.soldOn'))}</label>
            ${UI.dateInput({ role: 'store-date', value: UI.localISO() })}</div>
        </div>
        <div class="field"><label>${esc(t('store.buyer'))} <span class="small muted">(${esc(t('common.optional'))})</span></label>
          <select class="select" name="swimmer">
            <option value="">${esc(t('store.walkIn'))}</option>
            ${swimmers.map((s) => `<option value="${esc(s.id)}">${esc(UI.swimmerLabel(s))}</option>`).join('')}
          </select></div>
        <div class="field"><label>${esc(t('store.note'))} <span class="small muted">(${esc(t('common.optional'))})</span></label>
          <input class="input" name="note" dir="auto"></div>
        <p class="small muted" style="margin:0">${esc(t('store.sellHint'))}</p>
      </div>`,
      confirmLabel: t('store.confirmSale'),
      onConfirm: async (root) => {
        const productId = (root.querySelector('[name=product]') || {}).value;
        const qty = Number((root.querySelector('[name=qty]') || {}).value || 1);
        const method = (root.querySelector('[name=method]') || {}).value || 'cash';
        const swimmerId = (root.querySelector('[name=swimmer]') || {}).value || null;
        const note = ((root.querySelector('[name=note]') || {}).value || '').trim() || null;
        const soldOn = UI.parseDmy((root.querySelector('[data-role="store-date"]') || {}).value || '');
        if (!productId) { UI.toast(t('store.needProduct'), 'error'); return; }
        if (!(qty >= 1)) { UI.toast(t('store.needQty'), 'error'); return; }
        if (!soldOn) { UI.toast(t('common.badDate'), 'error'); return; }
        const res = await StoreAPI.sell({ productId, qty, method, soldOn, swimmerId, note });
        UI.closeModal();
        UI.toast(t('store.sold', { total: money(res.total || 0) }));
        if (res.out) UI.toast(t('store.outAfterSale', { name: res.product || '' }), 'error', 6000);
        else if (res.low) UI.toast(t('store.lowAfterSale', { name: res.product || '', n: UI.num(res.stock_after) }), 'error', 5000);
        App.route();
      },
    });
  }

  function stockModal(p) {
    UI.openModal({
      title: t('store.moveStockTitle', { name: label(p) }),
      body: `<div class="stack">
        <div class="field"><label>${esc(t('store.moveKind'))}</label>
          <select class="select" name="kind">
            <option value="in">${esc(t('store.kind.in'))}</option>
            <option value="adjust">${esc(t('store.kind.adjust'))}</option>
          </select></div>
        <div class="field"><label>${esc(t('store.qty'))}</label>
          <input class="input" name="qty" type="number" step="1" dir="ltr" value="1"></div>
        <div class="field"><label>${esc(t('store.note'))}</label>
          <input class="input" name="note" dir="auto" placeholder="${esc(t('store.moveNoteHint'))}"></div>
        <p class="small muted" style="margin:0">${esc(t('store.moveHint'))}</p>
      </div>`,
      confirmLabel: t('common.save'),
      onConfirm: async (root) => {
        const kind = (root.querySelector('[name=kind]') || {}).value || 'in';
        const qty = Number((root.querySelector('[name=qty]') || {}).value || 0);
        const note = ((root.querySelector('[name=note]') || {}).value || '').trim() || null;
        if (!qty) { UI.toast(t('store.needQty'), 'error'); return; }
        if (kind === 'in' && qty < 0) { UI.toast(t('store.needQty'), 'error'); return; }
        const res = await StoreAPI.stockMove({ productId: p.id, qty, kind, note });
        UI.closeModal();
        UI.toast(t('store.stockNow', { n: UI.num(res.stock_after) }));
        App.route();
      },
    });
  }

  function archiveModal(p) {
    const archiving = !!p.is_active;
    UI.openModal({
      title: archiving ? t('common.archive') : t('common.restore'),
      body: `<p style="margin:0">${esc(archiving
        ? t('store.archiveAsk', { name: label(p) })
        : t('store.restoreAsk', { name: label(p) }))}</p>
        <p class="small muted" style="margin:8px 0 0">${esc(t('store.archiveNote'))}</p>`,
      confirmLabel: archiving ? t('common.archive') : t('common.restore'),
      onConfirm: async () => {
        await StoreAPI.setProductActive(p.id, !p.is_active);
        UI.closeModal();
        UI.toast(t('common.saved'));
        App.route();
      },
    });
  }

  // ---------- wiring: this screen owns its own buttons ----------
  function bind(view, d) {
    if (!API.isStaff() || !manage()) return;
    const byId = (id) => (d.products || []).find((p) => p.id === id);
    view.querySelectorAll('[data-store]').forEach((el) => {
      el.addEventListener('click', () => {
        const what = el.dataset.store;
        const p = byId(el.dataset.id);
        try {
          if (what === 'new-product') productModal(null);
          else if (what === 'sell') sellModal(d, null);
          else if (what === 'sell-one') sellModal(d, el.dataset.id);
          else if (what === 'edit' && p) productModal(p);
          else if (what === 'stock' && p) stockModal(p);
          else if (what === 'archive' && p) archiveModal(p);
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      });
    });
  }

  return { page, bind };
})();
