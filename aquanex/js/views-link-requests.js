// AQUANEX — the academy's link queue, the design Claude made (ad1..ad4).
//
// One list, one panel. The panel is the same panel in both states: it shows the
// request, and when the admin chooses «رفض» the reasons open inside it. The list
// is a table on a desktop and a stack of rows on a phone, because the club runs
// from a phone as often as from a desk.
const ViewsLinkRequests = (() => {
  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`linkreq.${key}`);
        if (typeof v === 'string' && v !== `linkreq.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n: keep the Arabic */ }
    return fallback;
  };
  const W = () => ({
    title: t('title', 'طلبات الربط'),
    sub: t('sub', 'كل طلب محتاج موافقة قبل ما تظهر بيانات السبّاح لولي الأمر.'),
    eyeNew: t('eyeNew', 'طلبات جديدة'),
    eyeNone: t('eyeNone', 'مفيش طلبات جديدة'),
    emptyTitle: t('emptyTitle', 'مفيش طلبات ربط جديدة'),
    emptySub: t('emptySub', 'لما ولي أمر يستخدم كود ربط، الطلب هيظهر هنا.'),
    issue: t('issue', 'إصدار كود ربط'),
    thParent: t('thParent', 'اسم ولي الأمر'), thPhone: t('thPhone', 'الموبايل'),
    thCode: t('thCode', 'الكود المستخدم'), thSwimmer: t('thSwimmer', 'السبّاح المقترح'),
    thWhen: t('thWhen', 'وقت الطلب'), thStatus: t('thStatus', 'الحالة'),
    chipPending: t('chipPending', 'بانتظار المراجعة'),
    chipApproved: t('chipApproved', 'تم الربط'),
    chipRejected: t('chipRejected', 'مرفوض'),
    foot: t('foot', 'آخر تحديث للطابور'),
    mobile: t('mobile', 'الموبايل'), code: t('code', 'الكود'),
    swimmer: t('swimmer', 'السبّاح'), when: t('when', 'وقت الطلب'),
    codeNote: t('codeNote', 'الكود صالح ٣٠ يومًا ومستخدمش قبل كده'),
    approve: t('approve', 'موافقة'), reject: t('reject', 'رفض'),
    reason: t('reason', 'السبب'),
    whyWrong: t('whyWrong', 'الكود مش بتاع السبّاح'),
    whyUnknown: t('whyUnknown', 'الولي مش مسجّل عند الأكاديمية'),
    whyOther: t('whyOther', 'سبب آخر'),
    reasonHint: t('reasonHint', 'اكتب السبب'),
    confirmReject: t('confirmReject', 'تأكيد الرفض'),
    rejectNote: t('rejectNote', 'الولي هيوصله سبب الرفض في التطبيق.'),
    group: t('group', 'مجموعة'),
    level: t('level', 'مستوى'),
    pickFirst: t('pickFirst', 'اختار طلب من القائمة.'),
    done: t('done', 'تم'),
    failed: t('failed', 'تعذّر تنفيذ الطلب.'),
  });

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const bdi = (s) => `<bdi dir="ltr">${esc(s)}</bdi>`;
  // a number a manager reads aloud or dials: 4-3-4 for a local Egyptian line, and the
  // same grouping behind the country code for one written in full. Latin digits, LTR.
  const fmtPhone = (value) => {
    const d = String(value || '').replace(/[^0-9+]/g, '');
    const digits = d.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 11) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
    if (digits.length === 12 && digits.startsWith('20')) {
      return `+20 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
    }
    const tail = digits.slice(-8);
    const head = digits.slice(0, digits.length - 8);
    const grouped = `${tail.slice(0, 4)} ${tail.slice(4)}`;
    return head ? `${head} ${grouped}` : grouped;
  };

  // «اليوم ١:٢٤ ص» — the design's own wording for the queue's time column
  const AR_D = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  const num = (n) => String(n).split('').map((c) => (/\d/.test(c) ? AR_D[Number(c)] : c)).join('');
  function whenText(iso, now) {
    const d = new Date(iso);
    const today = new Date(now || Date.now());
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(today) - day(d)) / 86400000);
    let h = d.getHours();
    const suffix = h >= 12 ? 'م' : 'ص';
    h = h % 12 || 12;
    const m = String(d.getMinutes()).padStart(2, '0');
    const clock = `${bdi(num(h))}:${bdi(num(m))} ${esc(suffix)}`;
    if (diff === 0) return `اليوم ${clock}`;
    if (diff === 1) return `أمس ${clock}`;
    return `${bdi(num(d.getDate()))}/${bdi(num(d.getMonth() + 1))} ${clock}`;
  }

  const statusChip = (status) => {
    const w = W();
    const map = { pending: w.chipPending, approved: w.chipApproved, rejected: w.chipRejected };
    return `<span class="chip ${status === 'pending' ? '' : 'quiet'}">${esc(map[status] || status)}</span>`;
  };

  const swimmerLine = (row) => {
    const s = row.swimmers || {};
    const w = W();
    const bits = [s.full_name || ''];
    // the level is the club's own text («الفريق»، «المستوى 3»): show it, do not reformat it
    if (s.level) bits.push(String(s.level));
    const g = row.group_name || s.group_name;
    if (g) bits.push(`${w.group} ${g}`);
    return bits.filter(Boolean).join(' — ');
  };

  const css = `
  .lr .eye { color:var(--muted, #A9BACD); font-size:13px; margin-bottom:8px; }
  .lr h1 { font:600 46px/1.35 "El Messiri", serif; margin:0; }
  .lr .sub { color:var(--muted, #A9BACD); margin-top:6px; }
  .lr table { width:100%; border-collapse:collapse; margin-top:40px; table-layout:fixed; }
  .lr th, .lr td { text-align:right; padding:0 6px; border-bottom:1px solid var(--line, rgba(255,255,255,.13)); white-space:nowrap; }
  .lr th { font-weight:400; font-size:13px; color:var(--muted, #A9BACD); height:44px; }
  .lr td { height:76px; font-size:14px; }
  .lr .name { font-weight:600; font-size:16px; }
  .lr .muted { color:var(--muted, #A9BACD); }
  .lr .code { letter-spacing:.08em; font-weight:500; }
  /* a status label, not a tap target: the shell's 44px chip minimum does not apply here */
  .lr .chip { display:inline-block; height:auto; min-height:0; border:1px solid #C9A227; color:#C9A227;
    border-radius:20px; padding:2px 10px; font-size:12px; white-space:nowrap; }
  .lr .chip.quiet { border-color:rgba(255,255,255,.25); color:var(--muted, #A9BACD); }
  .lr .foot { margin-top:18px; font-size:13px; color:var(--muted, #A9BACD); }
  .lr .empty { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center;
    border-top:1px solid var(--line, rgba(255,255,255,.13)); margin-top:36px; padding:64px 0; gap:8px; }
  .lr .empty h2 { font:600 34px/1.4 "El Messiri", serif; margin:0; }
  .lr .btn { display:inline-flex; align-items:center; justify-content:center; min-height:48px; padding:0 24px;
    border:1px solid rgba(255,255,255,.13); border-radius:6px; font-weight:600; cursor:pointer; background:none; color:inherit; }
  .lr .btn.line { border-color:#C9A227; color:#C9A227; }
  .lr .btn.gold { background:#C9A227; border-color:#C9A227; color:#071D35; }
  .lr .split { display:flex; gap:32px; margin-top:8px; align-items:flex-start; }
  .lr .list { flex:1; min-width:0; }
  .lr .list h1 { font-size:38px; }
  .lr .item { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:16px 14px;
    border-bottom:1px solid var(--line, rgba(255,255,255,.13)); cursor:pointer; }
  .lr .item.sel { background:rgba(255,255,255,.05); border-right:2px solid #C9A227; }
  .lr .item strong { display:block; font-size:16px; }
  .lr .item small { display:block; color:var(--muted, #A9BACD); font-size:13px; }
  .lr .panel .chip { align-self:flex-start; }
  .lr .panel { width:400px; flex:none; border:1px solid var(--line, rgba(255,255,255,.13)); border-radius:10px;
    padding:24px 26px; display:flex; flex-direction:column; gap:2px; }
  .lr .panel h2 { font:600 32px/1.4 "El Messiri", serif; margin:12px 0 0; }
  .lr .panel .rel { color:var(--muted, #A9BACD); }
  .lr dl { margin:18px 0 0; border-top:1px solid var(--line, rgba(255,255,255,.13)); }
  .lr dl div { display:flex; justify-content:space-between; gap:16px; padding:12px 0;
    border-bottom:1px solid var(--line, rgba(255,255,255,.13)); }
  .lr dt { color:var(--muted, #A9BACD); flex:none; }
  .lr dd { text-align:left; margin:0; }
  .lr .note { font-size:13px; color:var(--muted, #A9BACD); margin-top:10px; }
  .lr .actions { display:flex; gap:12px; margin-top:22px; }
  .lr .actions .btn { flex:1; }
  .lr fieldset { border:0; margin:14px 0 0; }
  .lr legend { font-weight:600; margin-bottom:4px; }
  .lr .opt { display:flex; align-items:center; gap:10px; padding:4px 0; cursor:pointer; }
  .lr .opt input { accent-color:#C9A227; width:16px; height:16px; }
  .lr textarea { width:100%; height:66px; resize:none; margin-top:8px; padding:10px 12px; background:transparent;
    color:inherit; border:1px solid var(--line, rgba(255,255,255,.13)); border-radius:6px; font:inherit; }
  .lr .end { margin-top:18px; }
  .lr .end .btn { width:100%; }
  .lr .err { color:#F0A6A6; font-size:13px; margin-top:8px; min-height:18px; }
  /* a phone: the table becomes rows and the panel sits under the list */
  @media (max-width: 900px) {
    .lr h1 { font-size:32px; }
    .lr table, .lr thead, .lr tbody, .lr th, .lr tr { display:block; }
    .lr thead { display:none; }
    .lr tr { border-bottom:1px solid var(--line, rgba(255,255,255,.13)); padding:12px 0; }
    .lr td { display:block; height:auto; padding:2px 0; white-space:normal; border:0; }
    .lr td[data-k]::before { content:attr(data-k) " "; color:var(--muted, #A9BACD); font-size:12px; }
    .lr .split { flex-direction:column; gap:18px; }
    .lr .panel { width:100%; }
    /* the 44px touch minimum belongs to a tappable chip, not a status label */
    .lr .chip { min-height:0; height:auto; padding:2px 10px; }
    .lr { padding-bottom:28px; }
    .lr .panel h2 { font-size:26px; }
  }
  `;

  function page(data = {}) {
    const w = W();
    const rows = (data.requests || []).filter((r) => r.status === 'pending');
    // the design's first screen is the table on its own: the panel opens on a pick
    const selected = data.selected || null;
    const rejectMode = Boolean(data.rejectMode);
    const row = rows.find((r) => r.id === selected) || null;
    const now = data.now || new Date();

    const head = `<p class="eye">الأكاديمية · ${rows.length ? `${bdi(num(rows.length))} ${esc(w.eyeNew)}` : esc(w.eyeNone)}</p>
      <h1>${esc(w.title)}</h1><p class="sub">${esc(w.sub)}</p>`;

    if (!rows.length) {
      return `<div class="lr"><style>${css}</style>${head}
        <div class="empty"><h2>${esc(w.emptyTitle)}</h2><p class="sub">${esc(w.emptySub)}</p>
          <a class="btn line" href="#/swimmers">${esc(w.issue)}</a></div></div>`;
    }

    const table = `<table data-table><thead><tr>
        <th>${esc(w.thParent)}</th><th>${esc(w.thPhone)}</th><th>${esc(w.thCode)}</th>
        <th>${esc(w.thSwimmer)}</th><th>${esc(w.thWhen)}</th><th>${esc(w.thStatus)}</th></tr></thead>
      <tbody>${rows.map((r) => `<tr data-row="${esc(r.id)}">
        <td class="name">${esc(r.full_name || '—')}</td>
        <td data-k="${esc(w.thPhone)}">${r.phone ? bdi(fmtPhone(r.phone)) : '—'}</td>
        <td data-k="${esc(w.thCode)}">${bdi((r.swimmer_link_codes && r.swimmer_link_codes.code) || '—')}</td>
        <td data-k="${esc(w.thSwimmer)}">${esc(swimmerLine(r))}</td>
        <td data-k="${esc(w.thWhen)}" class="muted">${whenText(r.created_at, now)}</td>
        <td data-k="${esc(w.thStatus)}">${statusChip(r.status)}</td></tr>`).join('')}</tbody></table>
      <p class="foot">${esc(w.foot)}: ${whenText(now, now)}</p>`;

    // one panel, two states: the request, and the same request with the reasons open
    const detail = row ? `<section class="panel">
        ${statusChip(row.status)}
        <h2>${esc(row.full_name || '—')}</h2>
        <p class="rel">${esc(row.relation === 'mother' ? 'أم' : 'أب')}</p>
        <dl>
          <div><dt>${esc(w.mobile)}</dt><dd>${row.phone ? bdi(fmtPhone(row.phone)) : '—'}</dd></div>
          <div><dt>${esc(w.code)}</dt><dd>${bdi((row.swimmer_link_codes && row.swimmer_link_codes.code) || '—')}</dd></div>
          <div><dt>${esc(w.swimmer)}</dt><dd>${esc(swimmerLine(row))}</dd></div>
          <div><dt>${esc(w.when)}</dt><dd>${whenText(row.created_at, now)}</dd></div>
        </dl>
        <p class="note">${esc(w.codeNote)}</p>
        ${rejectMode ? `
          <fieldset><legend>${esc(w.reason)}</legend>
            <label class="opt"><input type="radio" name="lr-why" value="wrong_code" checked>${esc(w.whyWrong)}</label>
            <label class="opt"><input type="radio" name="lr-why" value="unknown_parent">${esc(w.whyUnknown)}</label>
            <label class="opt"><input type="radio" name="lr-why" value="other">${esc(w.whyOther)}</label>
          </fieldset>
          <textarea id="lr-note" placeholder="${esc(w.reasonHint)}" aria-label="${esc(w.reasonHint)}"></textarea>
          <div class="end"><button class="btn gold" data-confirm-reject>${esc(w.confirmReject)}</button>
            <p class="note" style="text-align:center">${esc(w.rejectNote)}</p></div>`
    : `<div class="actions"><button class="btn gold" data-approve>${esc(w.approve)}</button>
            <button class="btn" data-reject>${esc(w.reject)}</button></div>`}
        <p class="err" id="lr-err"></p>
      </section>` : '';

    if (!row) {
      // nothing picked: the queue alone, exactly as the design's first screen
      return `<div class="lr"><style>${css}</style>${head}${table.replace('<tr data-row', '<tr data-pick').replace(/data-row=/g, 'data-pick=')}</div>`;
    }
    return `<div class="lr"><style>${css}</style>
      <div class="split"><section class="list">${head.replace(/<p class="eye">.*?<\/p>/, '')}
        ${rows.map((r) => `<div class="item ${r.id === selected ? 'sel' : ''}" data-pick="${esc(r.id)}">
          <div><strong>${esc(r.full_name || '—')}</strong>
            <small>${esc(swimmerLine(r))}</small>
            <small>${whenText(r.created_at, now)}</small></div>
          ${statusChip(r.status)}</div>`).join('')}
      </section>${detail}</div></div>`;
  }

  function bind(view, data, ctx = {}) {
    const API = ctx.API || (typeof window !== 'undefined' && window.API);
    const state = { selected: data.selected || null, rejectMode: Boolean(data.rejectMode) };
    const err = (m) => { const el = view.querySelector('#lr-err'); if (el) el.textContent = m; };
    // the panel opens in place: the queue is already on screen, no need to reload it
    const rerender = () => {
      view.innerHTML = page({ ...data, selected: state.selected, rejectMode: state.rejectMode });
      bind(view, { ...data, selected: state.selected, rejectMode: state.rejectMode }, ctx);
    };

    view.addEventListener('click', async (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        state.selected = pick.dataset.pick;
        state.rejectMode = false;
        rerender();
        return;
      }
      const reject = e.target.closest('[data-reject]');
      if (reject) { state.rejectMode = true; rerender(); return; }
      const confirm = e.target.closest('[data-confirm-reject]');
      if (confirm) {
        const why = (view.querySelector('input[name="lr-why"]:checked') || {}).value || 'other';
        const note = ((view.querySelector('#lr-note') || {}).value || '').trim();
        const label = why === 'wrong_code' ? W().whyWrong : why === 'unknown_parent' ? W().whyUnknown : W().whyOther;
        confirm.disabled = true;
        try {
          await API.decideLinkRequest(state.selected, false, note ? `${label} — ${note}` : label);
          state.selected = null; state.rejectMode = false;
          if (ctx.refresh) ctx.refresh(); else rerender();
        } catch (ex) { err(String(ex.message || ex)); confirm.disabled = false; }
        return;
      }
      const approve = e.target.closest('[data-approve]');
      if (approve) {
        approve.disabled = true;
        try {
          await API.decideLinkRequest(state.selected, true, null);
          state.selected = null; state.rejectMode = false;
          if (ctx.refresh) ctx.refresh(); else rerender();
        } catch (ex) { err(String(ex.message || ex)); approve.disabled = false; }
      }
    });
  }

  return { page, bind, _when: whenText };
})();

if (typeof window !== 'undefined') window.ViewsLinkRequests = ViewsLinkRequests;
