// AQUANEX — the parent's own account: sign up, wait for the academy, link a swimmer.
//
// The six screens are the design Claude made (cc1..cc6): navy and gold, the app's own
// fonts (El Messiri for the big line, IBM Plex Sans Arabic for the rest).
//
// Two rules run through it:
//   · the phone number is who the parent is. The email is derived from it and never
//     shown: p<digits>@parent.aquanex.local. Sign-in accepts the number or an email.
//   · before the academy approves, no screen names the swimmer. The code is not the
//     door; the approval is.
const ParentSignup = (() => {
  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`psu.${key}`);
        if (typeof v === 'string' && v !== `psu.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n: keep the Arabic */ }
    return fallback;
  };

  const W = () => ({
    createTitle: t('createTitle', 'أنشئ حسابك'),
    createLead: t('createLead', 'الحساب بيوصلك لبيانات ابنك بعد موافقة الأكاديمية.'),
    name: t('name', 'الاسم الكامل'), nameHint: t('nameHint', 'اكتب اسمك'),
    phone: t('phone', 'رقم الموبايل'), phoneHint: t('phoneHint', '01XX XXX XXXX'),
    password: t('password', 'كلمة السر'),
    codeLabel: t('codeLabel', 'كود الربط'), codeHint: t('codeHint', '(٨ خانات)'),
    codeHelp: t('codeHelp', 'الكود من الأكاديمية. لو مش معاك، اطلبه من مكتب الاستقبال.'),
    create: t('create', 'أنشئ الحساب'),
    haveAccount: t('haveAccount', 'عندك حساب؟'), signIn: t('signIn', 'سجّل الدخول'),
    pendingChip: t('pendingChip', 'قيد المراجعة'),
    pendingTitle: t('pendingTitle', 'طلبك وصل'),
    pendingLead: t('pendingLead', 'الأكاديمية بتراجع الطلب. عادةً بيتم في نفس يوم العمل.'),
    code: t('code', 'الكود'), swimmer: t('swimmer', 'السبّاح'),
    swimmerAfter: t('swimmerAfter', 'يظهر بعد الموافقة'),
    refresh: t('refresh', 'تحديث الحالة'),
    pendingNote: t('pendingNote', 'لو اتأخر، كلّم مكتب الأكاديمية.'),
    noneTitle: t('noneTitle', 'مفيش سبّاح مربوط'),
    noneLead: t('noneLead', 'اربط حسابك بكود من الأكاديمية، أو تواصل مع النادي.'),
    link: t('link', 'اربط'),
    linkNote: t('linkNote', 'الكود بيجي من الأكاديمية، ومحتاج موافقة قبل ما تظهر البيانات.'),
    contactClub: t('contactClub', 'تواصل مع النادي'),
    group: t('group', 'المجموعة'),
    linkedLead: t('linkedLead', 'تم ربط الحساب. من هنا تشوف الحضور والرصيد والأزمنة.'),
    openHome: t('openHome', 'افتح الرئيسية'),
    settings: t('settings', 'الإعدادات'),
    account: t('account', 'الحساب'), mobile: t('mobile', 'رقم الموبايل'),
    verified: t('verified', 'مُتحقق'),
    linkedSwimmers: t('linkedSwimmers', 'السبّاحون المرتبطون'),
    askAnother: t('askAnother', '+ طلب ربط سبّاح آخر'),
    language: t('language', 'اللغة'), notifications: t('notifications', 'الإشعارات'),
    enableNotif: t('enableNotif', 'تشغيل الإشعارات'),
    signOut: t('signOut', 'تسجيل الخروج'),
    languageTitle: t('languageTitle', 'لغة التطبيق'),
    arabic: t('arabic', 'العربية'), arabicSub: t('arabicSub', 'لغة الشاشات الحالية'),
    english: t('english', 'English'), englishSub: t('englishSub', 'Change the app language'),
    langNote: t('langNote', 'يتغيّر اتجاه الشاشات مع اللغة.'),
    save: t('save', 'حفظ'),
    badCode: t('badCode', 'الكود مش صح. راجع الكود مع مكتب الأكاديمية.'),
    badCodeUsed: t('badCodeUsed', 'الكود ده مستخدم قبل كده.'),
    badCodeExpired: t('badCodeExpired', 'الكود ده انتهت صلاحيته.'),
    tooMany: t('tooMany', 'محاولات كثيرة. استنى ربع ساعة وجرّب تاني.'),
    noPhone: t('noPhone', 'الحساب ده مش مربوط برقم موبايل. اعمل حساب جديد برقمك عشان الأكاديمية تقدر تتواصل معاك.'),
    phoneTaken: t('phoneTaken', 'الرقم ده متسجل قبل كده — سجّل الدخول أو كلّم النادي'),
    weakPass: t('weakPass', 'كلمة السر ٨ حروف على الأقل.'),
    needPhone: t('needPhone', 'اكتب رقم موبايل صح.'),
    needName: t('needName', 'اكتب اسمك.'),
  });

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ---- the number is the identity ----
  // Egypt: 010/011/012/015 → +20…; anything else keeps its own country code.
  function normalizePhone(raw) {
    let d = String(raw || '').replace(/[^\d+]/g, '');
    if (d.startsWith('00')) d = `+${d.slice(2)}`;
    if (d.startsWith('+')) return `+${d.slice(1).replace(/\D/g, '')}`;
    if (/^01[0125]\d{8}$/.test(d)) return `+20${d.slice(1)}`;
    if (/^1[0125]\d{8}$/.test(d)) return `+20${d}`;
    if (/^20\d{10}$/.test(d)) return `+${d}`;
    return d ? `+${d}` : '';
  }
  const phoneToEmail = (raw) => {
    const p = normalizePhone(raw);
    if (!p) return '';
    // .local is not a domain the auth provider accepts; this one is valid and has no mailbox
    return `p${p.replace(/\D/g, '')}@parents.aquanex.app`;
  };
  // the one place sign-in decides: an @ means an email, digits mean a phone
  const loginIdentifier = (raw) => {
    const v = String(raw || '').trim();
    if (!v) return '';
    return v.includes('@') ? v : phoneToEmail(v);
  };

  const css = `
  #view > .psu, .psu { --bg:#071D35; --fg:#F4F8FC; --dim:#A9B7C8; --line:rgba(244,248,252,.16); --gold:#C9A227;
    position:fixed !important; inset:0; background:var(--bg); color:var(--fg); overflow:auto;
    font:15px/1.6 "IBM Plex Sans Arabic", system-ui, sans-serif; }
  .psu * { box-sizing:border-box; margin:0; padding:0; }
  .psu .wrap { max-width:760px; margin:auto; min-height:100%; display:flex; flex-direction:column; padding:32px 32px 28px; }
  .psu h1 { font:600 40px/1.35 "El Messiri", serif; }
  .psu .lead { margin-top:12px; font-size:16px; color:var(--dim); }
  .psu .small { font-size:13px; color:var(--dim); }
  .psu .center { text-align:center; }
  .psu bdi { white-space:nowrap; unicode-bidi:isolate; }
  .psu .bottom { margin-top:auto; padding-top:24px; }
  .psu .field { margin-top:18px; border-bottom:1px solid var(--line); padding-bottom:8px; }
  .psu .field b { display:block; font-size:13px; font-weight:400; color:var(--dim); }
  .psu .field input { width:100%; margin-top:6px; background:none; border:0; outline:none; color:var(--fg);
    font:16px/1.5 "IBM Plex Sans Arabic", system-ui, sans-serif; }
  .psu .field input::placeholder { color:#6F829A; }
  .psu .code-label { display:block; margin-top:28px; font-size:15px; font-weight:700; }
  .psu .code { display:flex; gap:10px; margin-top:10px; direction:ltr; }
  .psu .code input { width:100%; height:48px; text-align:center; background:none; border:0; border-bottom:3px solid var(--gold);
    color:var(--fg); font:600 20px/1 "IBM Plex Sans Arabic", sans-serif; outline:none; }
  .psu .code input:nth-child(5) { margin-inline-start:14px; }
  /* the app's own .btn is white: this one is the design's gold, filled, navy text */
  #view > .psu .btn, .psu .btn { display:flex; align-items:center; justify-content:center; width:100%; min-height:54px;
    border-radius:8px; border:1px solid #C9A227 !important; background:#C9A227 !important; color:#071D35 !important;
    font:700 17px "IBM Plex Sans Arabic", sans-serif; cursor:pointer; text-decoration:none; }
  .psu .btn.ghost { background:transparent !important; color:#C9A227 !important; border-color:rgba(201,162,39,.55) !important; }
  .psu .btn:disabled { opacity:.55; }
  .psu .chip { align-self:flex-start; border:1px solid var(--gold); color:var(--gold); border-radius:20px;
    padding:2px 14px; font-size:13px; margin-bottom:14px; }
  /* the shell's .card is a white surface; these screens are navy, so the card is too,
     or the code and the swimmer line land white on white */
  /* the shell's .card is a white surface and the theme's rule outranks a two-class one,
     so the override names the body too: on the pending screen the code and the swimmer
     line were white on white */
  body .psu .card, .psu .card { background:transparent; box-shadow:none; color:inherit;
    border:1px solid var(--line); border-radius:12px; padding:4px 20px; margin-top:36px; }
  .psu .card .row span { color:var(--mut); }
  .psu .row { display:flex; justify-content:space-between; align-items:center; gap:12px; min-height:54px;
    border-bottom:1px solid var(--line); }
  .psu .row:last-child { border-bottom:0; }
  .psu h2 { margin-top:22px; font-size:13px; font-weight:600; color:var(--dim); border-bottom:1px solid var(--line); padding-bottom:6px; }
  .psu .verified { font-size:11px; color:var(--gold); border:1px solid rgba(201,162,39,.55); border-radius:10px;
    padding:0 8px; margin-inline-start:8px; }
  .psu .switch { width:44px; height:26px; border-radius:13px; background:var(--gold); position:relative; flex:none; }
  .psu .switch::after { content:""; position:absolute; width:20px; height:20px; border-radius:50%; background:var(--bg); top:3px; left:3px; }
  .psu .option { border:1px solid var(--line); border-radius:12px; padding:20px 22px; margin-top:16px; cursor:pointer; width:100%;
    text-align:start; background:none; color:var(--fg); }
  .psu .option strong { display:block; font:600 26px/1.3 "El Messiri", serif; }
  .psu .option.on { border:2px solid var(--gold); }
  .psu .link { color:var(--gold); background:none; border:0; cursor:pointer; font:inherit; min-height:44px; }
  .psu .err { color:#F0A6A6; font-size:13px; margin-top:12px; min-height:20px; }
  .psu .gold { color:var(--gold); }
  `;

  const codeInputs = (id) => `<div class="code" id="${id}">${Array.from({ length: 8 }, (_, i) =>
    `<input maxlength="1" inputmode="text" autocomplete="one-time-code" aria-label="${i + 1}">`).join('')}</div>`;

  const readCode = (root, id) => {
    const box = root.querySelector(`#${id}`);
    if (!box) return '';
    return Array.from(box.querySelectorAll('input')).map((i) => i.value).join('').toUpperCase();
  };

  function renderSignup() {
    const w = W();
    return `<div class="psu"><style>${css}</style><div class="wrap">
      <h1>${esc(w.createTitle)}</h1>
      <p class="lead">${esc(w.createLead)}</p>
      <div class="field"><b>${esc(w.name)}</b><input id="psu-name" placeholder="${esc(w.nameHint)}" autocomplete="name"></div>
      <div class="field"><b>${esc(w.phone)}</b><input id="psu-phone" inputmode="tel" dir="ltr" placeholder="${esc(w.phoneHint)}" autocomplete="tel"></div>
      <div class="field"><b>${esc(w.password)}</b><input id="psu-pass" type="password" placeholder="••••••••" autocomplete="new-password" minlength="8"></div>
      <span class="code-label">${esc(w.codeLabel)} <span class="small">${esc(w.codeHint)}</span></span>
      ${codeInputs('psu-code')}
      <p class="small" style="margin-top:12px">${esc(w.codeHelp)}</p>
      <p class="err" id="psu-err"></p>
      <div class="bottom">
        <button class="btn" id="psu-create">${esc(w.create)}</button>
        <p class="small center" style="margin-top:14px">${esc(w.haveAccount)}
          <a class="link" href="index.html">${esc(w.signIn)}</a></p>
      </div>
    </div></div>`;
  }

  function renderPending(data) {
    const w = W();
    const req = (data && data.requests && data.requests[0]) || {};
    return `<div class="psu"><style>${css}</style><div class="wrap">
      <div style="padding-top:60px">
        <span class="chip">${esc(w.pendingChip)}</span>
        <h1 style="font-size:48px">${esc(w.pendingTitle)}</h1>
        <p class="lead">${esc(w.pendingLead)}</p>
        <div class="card">
          <div class="row"><span class="small">${esc(w.code)}</span><bdi dir="ltr" style="font-weight:700;letter-spacing:2px">${esc(req.code || '—')}</bdi></div>
          <div class="row"><span class="small">${esc(w.swimmer)}</span><span>${esc(w.swimmerAfter)}</span></div>
        </div>
      </div>
      <div class="bottom">
        <button class="btn ghost" id="psu-refresh">${esc(w.refresh)}</button>
        <p class="small center" style="margin-top:14px">${esc(w.pendingNote)}</p>
      </div>
    </div></div>`;
  }

  function renderNone() {
    const w = W();
    return `<div class="psu"><style>${css}</style><div class="wrap">
      <div style="padding-top:40px">
        <h1>${esc(w.noneTitle)}</h1>
        <p class="lead">${esc(w.noneLead)}</p>
        <span class="code-label" style="margin-top:44px">${esc(w.codeLabel)}</span>
        ${codeInputs('psu-code')}
        <button class="btn" id="psu-link" style="margin-top:28px">${esc(w.link)}</button>
        <p class="small center" style="margin-top:14px">${esc(w.linkNote)}</p>
        <p class="err" id="psu-err"></p>
      </div>
      <div class="bottom center"><a class="link" href="#/notif">${esc(w.contactClub)}</a></div>
    </div></div>`;
  }

  function renderLinked(data) {
    const w = W();
    const s = (data && data.swimmer) || {};
    const g = (data && data.group) || '';
    return `<div class="psu"><style>${css}</style><div class="wrap">
      <div style="padding-top:80px">
        <h1 style="font-size:54px">${esc(String(s.full_name || ''))}</h1>
        ${g ? `<p style="font-size:20px;color:var(--gold);margin-top:4px">${esc(w.group)}: ${esc(g)}</p>` : ''}
        <p class="lead" style="border-top:1px solid var(--line);padding-top:24px;margin-top:28px">${esc(w.linkedLead)}</p>
      </div>
      <div class="bottom"><a class="btn" href="#/children">${esc(w.openHome)}</a></div>
    </div></div>`;
  }

  function renderSettings(data) {
    const w = W();
    const s = (data && data.swimmer) || null;
    const rows = (data && data.linked) || (s ? [{ name: s.full_name, relation: 'أب' }] : []);
    const name = (data && data.name) || '';
    const phone = (data && data.phone) || '';
    return `<div class="psu"><style>${css}</style><div class="wrap">
      <h1 style="font-size:34px">${esc(w.settings)}</h1>
      <h2>${esc(w.account)}</h2>
      <div class="row"><span class="small">${esc(w.name)}</span><span>${esc(name)}</span></div>
      <div class="row" style="border-bottom:0"><span class="small">${esc(w.mobile)}</span>
        <span><bdi dir="ltr">${esc(phone)}</bdi>${phone ? `<span class="verified">${esc(w.verified)}</span>` : ''}</span></div>
      <h2>${esc(w.linkedSwimmers)}</h2>
      ${rows.map((r) => `<div class="row"><span>${esc(r.name || '')}<br><span class="small">${esc(r.relation || '')}</span></span></div>`).join('')}
      <div class="row"><button class="link" id="psu-another">${esc(w.askAnother)}</button></div>
      <h2>${esc(w.language)}</h2>
      <div class="row"><span>${esc(w.arabic)}</span><span class="gold">✓</span></div>
      <div class="row" style="border-bottom:0"><bdi dir="ltr">English</bdi></div>
      <h2>${esc(w.notifications)}</h2>
      <div class="row" style="border-bottom:0"><span>${esc(w.enableNotif)}</span><span class="switch"></span></div>
      <div class="bottom center"><button class="link" id="psu-signout">${esc(w.signOut)}</button></div>
    </div></div>`;
  }

  function renderLanguage(current) {
    const w = W();
    const ar = (current || 'ar') === 'ar';
    return `<div class="psu"><style>${css}</style><div class="wrap">
      <div style="padding-top:56px">
        <h1>${esc(w.languageTitle)}</h1>
        <div style="margin-top:24px">
          <button class="option ${ar ? 'on' : ''}" data-lang="ar"><strong>${esc(w.arabic)}</strong><span class="small">${esc(w.arabicSub)}</span></button>
          <button class="option ${ar ? '' : 'on'}" data-lang="en"><strong><bdi dir="ltr">English</bdi></strong><span class="small"><bdi dir="ltr">${esc(w.englishSub)}</bdi></span></button>
        </div>
        <p class="small center" style="margin-top:20px">${esc(w.langNote)}</p>
      </div>
      <div class="bottom"><button class="btn" id="psu-save-lang">${esc(w.save)}</button></div>
    </div></div>`;
  }

  // the whole screen for a state the caller resolved from my_link_state
  function render(state, data = {}) {
    if (state === 'pending') return renderPending(data);
    if (state === 'none') return renderNone();
    if (state === 'linked') return renderLinked(data);
    if (state === 'settings') return renderSettings(data);
    if (state === 'language') return renderLanguage(data.locale);
    return renderSignup();
  }

  // the eight boxes behave like one field: type, jump on, backspace, paste
  function bindCode(root, id) {
    const box = root.querySelector(`#${id}`);
    if (!box) return;
    const inputs = Array.from(box.querySelectorAll('input'));
    inputs.forEach((el, i) => {
      el.addEventListener('input', () => {
        el.value = el.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-1);
        if (el.value && inputs[i + 1]) inputs[i + 1].focus();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !el.value && inputs[i - 1]) inputs[i - 1].focus();
      });
      el.addEventListener('paste', (e) => {
        const text = (e.clipboardData || window.clipboardData).getData('text').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (!text) return;
        e.preventDefault();
        text.slice(0, 8).split('').forEach((ch, k) => { if (inputs[k]) inputs[k].value = ch; });
        (inputs[Math.min(text.length, 8) - 1] || inputs[7]).focus();
      });
    });
  }

  const errorText = (err) => {
    const w = W();
    const msg = String((err && (err.message || err.error_description || err.hint)) || err || '');
    if (/invalid_code/.test(msg)) return w.badCode;
    if (/code_used/.test(msg)) return w.badCodeUsed;
    if (/code_expired/.test(msg)) return w.badCodeExpired;
    if (/too_many_attempts/.test(msg)) return w.tooMany;
    // the phone is the parent's identifier: a request without one is refused, not queued
    if (/phone_required/.test(msg)) return w.noPhone;
    if (/already registered|already exists|duplicate/i.test(msg)) return w.phoneTaken;
    if (/password/i.test(msg)) return w.weakPass;
    return msg || 'حصلت مشكلة. جرّب تاني.';
  };

  function mount(view, state, handlers = {}) {
    bindCode(view, 'psu-code');
    const err = (m) => { const el = view.querySelector('#psu-err'); if (el) el.textContent = m; };

    const create = view.querySelector('#psu-create');
    if (create) create.addEventListener('click', async () => {
      const w = W();
      const name = (view.querySelector('#psu-name') || {}).value || '';
      const phone = (view.querySelector('#psu-phone') || {}).value || '';
      const password = (view.querySelector('#psu-pass') || {}).value || '';
      const code = readCode(view, 'psu-code');
      if (!name.trim()) return err(w.needName);
      if (normalizePhone(phone).replace(/\D/g, '').length < 8) return err(w.needPhone);
      if (password.length < 8) return err(w.weakPass);
      err('');
      create.disabled = true;
      try {
        await handlers.signup({ name: name.trim(), phone, password, code });
      } catch (e) {
        err(errorText(e));
        create.disabled = false;
      }
      return undefined;
    });

    const link = view.querySelector('#psu-link');
    if (link) link.addEventListener('click', async () => {
      const code = readCode(view, 'psu-code');
      err('');
      link.disabled = true;
      try {
        await handlers.link(code);
      } catch (e) {
        err(errorText(e));
        link.disabled = false;
      }
    });

    const refresh = view.querySelector('#psu-refresh');
    if (refresh) refresh.addEventListener('click', () => handlers.refresh && handlers.refresh());

    const another = view.querySelector('#psu-another');
    if (another) another.addEventListener('click', () => handlers.askAnother && handlers.askAnother());

    const out = view.querySelector('#psu-signout');
    if (out) out.addEventListener('click', () => handlers.signOut && handlers.signOut());

    view.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
      view.querySelectorAll('[data-lang]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    const saveLang = view.querySelector('#psu-save-lang');
    if (saveLang) saveLang.addEventListener('click', () => {
      const picked = view.querySelector('[data-lang].on');
      handlers.setLocale && handlers.setLocale(picked ? picked.dataset.lang : 'ar');
    });
  }

  return { render, mount, normalizePhone, phoneToEmail, loginIdentifier, _errorText: errorText };
})();

if (typeof window !== 'undefined') window.ParentSignup = ParentSignup;
if (typeof module !== 'undefined' && module.exports) module.exports = ParentSignup;
