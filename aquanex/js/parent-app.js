// AQUANEX — the parent app: the design Claude made, on the club's real data.
//
// Three screens (home, performance, notifications) and the states the design
// names: no swimmer linked, no notifications, no times, error, offline, install.
// Nothing here invents a number: every figure comes from my_swimmer_card,
// swim_marks, attendance or the parent's own messages.
const ParentApp = (() => {
  const t = (key, fallback) => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.t === 'function') {
        const v = I18n.t(`papp.${key}`);
        if (typeof v === 'string' && v !== `papp.${key}` && v !== '') return v;
      }
    } catch (e) { /* no i18n: keep the Arabic */ }
    return fallback;
  };

  // the club names its branch in Arabic; an English screen shows the English name
  const isEn = () => {
    try {
      if (typeof I18n !== 'undefined' && I18n && typeof I18n.locale === 'function') return I18n.locale() === 'en';
    } catch (e) { /* no i18n: Arabic */ }
    return false;
  };

  const W = () => ({
    nextSession: t('nextSession', 'التمرين القادم'),
    renew: t('renew', 'جدّد الاشتراك'),
    subEnded: t('subEnded', 'انتهى الاشتراك'),
    balance: t('balance', 'رصيد التمارين'),
    remaining: t('remaining', 'متبقّي'),
    of: t('of', 'من'),
    attended: t('attended', 'حضر'),
    last30: t('last30', 'خلال ٣٠ يومًا'),
    lastNote: t('lastNote', 'آخر إشعار'),
    home: t('home', 'الرئيسية'), perf: t('perf', 'الأداء'), notif: t('notif', 'الإشعارات'),
    perfTitle: t('perfTitle', 'الأداء'),
    coachTab: t('coachTab', 'المدرب'),
    from: t('from', 'من'), to: t('to', 'إلى'),
    compareNote: t('compareNote', 'مقارنة بالأشهر الستة السابقة'),
    fasterIn: t('fasterIn', '{name} أسرع في {n} من {m} سباقات'),
    noCompare: t('noCompare', 'أزمنة جديدة من غير مقارنة بعد'),
    bestTime: t('bestTime', 'أفضل زمن'),
    faster: t('faster', 'أسرع'), slower: t('slower', 'أبطأ'),
    attendance: t('attendance', 'الحضور'),
    lastSix: t('lastSix', 'الأشهر الستة الأخيرة'),
    prevSix: t('prevSix', 'الأشهر السابقة'),
    progress: t('progress', 'التقدّم'),
    mastered: t('mastered', 'أتقن {n} من {m}'),
    noSkills: t('noSkills', 'لا يوجد تقييم مهارات بعد'),
    nextStep: t('nextStep', 'الخطوة القادمة'),
    coach: t('coach', 'المدرب'),
    enableNotif: t('enableNotif', 'فعّل إشعارات الهاتف'),
    notifTitle: t('notifTitle', 'الإشعارات'),
    filterAll: t('filterAll', 'الكل'), filterUnread: t('filterUnread', 'غير مقروء'),
    notifEmpty: t('notifEmpty', 'مفيش إشعارات جديدة'),
    notifEmptySub: t('notifEmptySub', 'لما يحصل جديد في حساب ابنك هيظهر هنا'),
    today: t('today', 'النهارده'), yesterday: t('yesterday', 'أمس'),
    daysAgo: t('daysAgo', 'من {n} أيام'),
    kindsLabel: t('kindsLabel', 'الأنواع'),
    pushBrowser: t('pushBrowser', 'إشعارات المتصفح'),
    savesInstantly: t('savesInstantly', 'أي تغيير بيتحفظ على طول'),
    quiet: t('quiet', 'ساعات الهدوء'), quietLine: t('quietLine', 'من ٩ م إلى ٨ ص'),
    kMessage: t('kMessage', 'رسائل الأكاديمية'), kSubscription: t('kSubscription', 'الاشتراك والدفع'),
    kAttendance: t('kAttendance', 'تسجيل الحضور'), kReminder: t('kReminder', 'تذكير التمرين'),
    kLink: t('kLink', 'ربط الحساب'), kNews: t('kNews', 'أخبار الأكاديمية'),
    notifSettings: t('notifSettings', 'إعدادات الإشعارات'),
    stayInLoop: t('stayInLoop', 'خلّي الأكاديمية توصلك'),
    permissionBody: t('permissionBody', 'هتوصلك رسائل الأكاديمية والحضور ومواعيد التمرين. وتقدر تقفل أي نوع منها وقت ما تحب.'),
    turnOn: t('turnOn', 'شغّل الإشعارات'), notNow: t('notNow', 'مش دلوقتي'),
    installBannerTitle: t('installBannerTitle', 'ثبّت التطبيق على الشاشة الرئيسية'),
    installBannerSub: t('installBannerSub', 'أسرع، ومكانه مع تطبيقاتك'),
    installCta: t('installCta', 'ثبّت'),
    installScreen: t('installScreen', 'ثبّت التطبيق'),
    iphoneOnly: t('iphoneOnly', 'على الآيفون، التثبيت بيتم من سفاري'),
    step1: t('step1', 'دوس على زر المشاركة'), step2: t('step2', 'اختار إضافة إلى الشاشة الرئيسية'),
    iosNote: t('iosNote', 'الإشعارات على الآيفون بتشتغل بعد التثبيت بس.'),
    doneBtn: t('doneBtn', 'تم'),
    markAll: t('markAll', 'تعليم الكل كمقروء'),
    noSwimmer: t('noSwimmer', 'لم يُربط أي سبّاح بحسابك بعد'),
    contactClub: t('contactClub', 'تواصل مع النادي'),
    noNotif: t('noNotif', 'لا توجد إشعارات بعد'),
    refresh: t('refresh', 'تحديث'),
    noTimes: t('noTimes', 'لا توجد أزمنة مسجلة بعد'),
    noNext: t('noNext', 'لا يوجد تمرين قادم'),
    backHome: t('backHome', 'العودة للرئيسية'),
    loadFailed: t('loadFailed', 'تعذّر تحميل البيانات'),
    retry: t('retry', 'أعد المحاولة'),
    offline: t('offline', 'لا يوجد اتصال.'),
    lastUpdate: t('lastUpdate', 'آخر تحديث'),
    installTitle: t('installTitle', 'ثبّت التطبيق على الشاشة الرئيسية'),
    installOnce: t('installOnce', 'تظهر هذه الشاشة مرة واحدة'),
    iphone: t('iphone', 'آيفون'), iphoneHow: t('iphoneHow', 'زر المشاركة ← إضافة إلى الشاشة الرئيسية'),
    android: t('android', 'أندرويد'), androidHow: t('androidHow', 'اضغط «تثبيت»'),
    enable: t('enable', 'فعّل الإشعارات'),
    strokes: {
      free: t('stroke.free', 'حرة'), back: t('stroke.back', 'ظهر'),
      breast: t('stroke.breast', 'صدر'), fly: t('stroke.fly', 'فراشة'),
    },
    m: t('m', 'م'),
    sec: t('sec', 'ث'),
  });

  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  // the day name follows the language, the Arabic stays as the fallback
  const dayName = (i) => t(`day${i}`, DAYS_AR[i]);

  const dmy = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
  };
  const longDate = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  };
  const hhmm = (time) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
    if (!m) return '';
    const h24 = Number(m[1]);
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${m[2]}`;
  };
  const ampm = (time) => {
    const m = /^(\d{1,2}):/.exec(String(time || ''));
    return m && Number(m[1]) >= 12 ? t('pm', 'م') : t('am', 'ص');
  };
  const clock = (seconds) => {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return '—';
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    const sec = Math.floor(rest);
    const h = Math.round((rest - sec) * 100);
    return m > 0 ? `${m}:${String(sec).padStart(2, '0')}.${String(h).padStart(2, '0')}`
      : `${sec}.${String(h).padStart(2, '0')}`;
  };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ---- the arithmetic, kept out of the markup so it can be checked ----
  function nextSession(groups, now) {
    const today = now || new Date();
    let best = null;
    for (const g of groups || []) {
      for (const slot of g.slots || []) {
        // day_of_week: 0 = Sunday, the way the club's schedule stores it
        for (let ahead = 0; ahead < 8; ahead += 1) {
          const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ahead);
          if (d.getDay() !== Number(slot.day_of_week)) continue;
          const when = new Date(`${iso(d)}T${String(slot.starts_at).slice(0, 5)}:00`);
          if (when <= today && ahead === 0) continue;
          if (!best || when < best.when) best = { when, slot, group: g, date: iso(d) };
          break;
        }
      }
    }
    return best;
  }

  function attendanceSplit(rows, now) {
    const today = now || new Date();
    const cut = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    cut.setMonth(cut.getMonth() - 6);
    const cutIso = iso(cut);
    const prevCut = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    prevCut.setMonth(prevCut.getMonth() - 12);
    const prevIso = iso(prevCut);
    const present = (r) => r.status === 'present';
    const inLast = (rows || []).filter((r) => String(r.session_date).slice(0, 10) >= cutIso);
    const inPrev = (rows || []).filter((r) => {
      const d = String(r.session_date).slice(0, 10);
      return d >= prevIso && d < cutIso;
    });
    const pct = (list) => (list.length ? Math.round((list.filter(present).length / list.length) * 100) : null);
    return {
      last: { total: inLast.length, present: inLast.filter(present).length, pct: pct(inLast) },
      prev: { total: inPrev.length, present: inPrev.filter(present).length, pct: pct(inPrev) },
      cutIso, prevIso,
    };
  }

  // the best time per stroke and distance, this half year against the one before
  function bestTimes(marks, now) {
    const today = now || new Date();
    const cut = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    cut.setMonth(cut.getMonth() - 6);
    const cutIso = iso(cut);
    const groups = new Map();
    for (const m of marks || []) {
      const key = `${m.stroke}|${m.distance_m}`;
      const day = String(m.recorded_on).slice(0, 10);
      const g = groups.get(key) || { stroke: m.stroke, distance: Number(m.distance_m), now: null, before: null };
      if (day >= cutIso) {
        if (g.now === null || Number(m.seconds) < g.now) g.now = Number(m.seconds);
      } else if (g.before === null || Number(m.seconds) < g.before) g.before = Number(m.seconds);
      groups.set(key, g);
    }
    return [...groups.values()]
      .filter((g) => g.now !== null)
      .sort((a, b) => a.stroke.localeCompare(b.stroke) || a.distance - b.distance)
      .map((g) => ({ ...g, delta: g.before === null ? null : g.now - g.before }));
  }

  const css = `
  .pa { background:#071D35; color:#fff; min-height:100%; margin:0; padding:0 0 90px;
    font:400 14px/1.55 "IBM Plex Sans Arabic", Tahoma, sans-serif; }
  .pa * { box-sizing:border-box; }
  .pa .body { padding:0 28px; }
  .pa .top { display:flex; justify-content:space-between; align-items:baseline; padding:26px 0 14px; }
  .pa h1 { font:600 24px/1.4 "El Messiri", serif; margin:0; }
  .pa h2 { font:600 19px/1.4 "El Messiri", serif; margin:0; }
  .pa .brand { font-size:12px; letter-spacing:.28em; color:#AEBBCC; direction:ltr; }
  .pa .sm { font-size:13px; color:#AEBBCC; }
  .pa .g { color:#C9A227; }
  .pa .sec { border-top:1px solid rgba(255,255,255,.13); padding:18px 0; }
  html body .pa .btn { display:inline-flex; align-items:center; justify-content:center; min-height:44px; padding:0 22px;
    border:1px solid #C9A227; border-radius:8px; background:none; color:#C9A227; font-size:14px; text-decoration:none; cursor:pointer; }
  html body .pa .btn:hover { background:rgba(201,162,39,.10); border-color:#C9A227; }
  .pa .hero { padding:14px 0 22px; border-top:1px solid rgba(255,255,255,.13); }
  .pa .time { display:flex; align-items:center; gap:16px; margin:2px 0 6px; }
  .pa .time bdi { font:600 144px/1.05 "El Messiri", serif; letter-spacing:-.02em; font-variant-numeric:lining-nums; }
  .pa .time span { font:600 48px/1 "El Messiri", serif; color:#C9A227; position:relative; top:-26px; }
  /* "PM" is two wide letters where the design has one: it needs its own scale to stay on the line */
  html[lang="en"] .pa .time bdi { font-size:118px; }
  html[lang="en"] .pa .time span { font-size:26px; top:-34px; letter-spacing:.06em; }
  .pa .alert { display:flex; justify-content:space-between; align-items:center; gap:12px; }
  .pa .alert p { font-weight:500; margin:0; }
  .pa .duo { display:flex; align-items:center; }
  .pa .duo > div { flex:1; display:flex; align-items:center; gap:18px; }
  .pa .duo > div:first-child { flex:1.1; }
  .pa .duo > div + div { flex:.9; border-inline-start:1px solid rgba(255,255,255,.13); padding-inline-start:20px; display:block; }
  .pa .big { font:600 32px/1.2 "El Messiri", serif; margin:0; }
  .pa .note { display:flex; gap:12px; border-top:1px solid rgba(255,255,255,.13); padding:19px 0; }
  .pa .dot { flex:none; width:7px; height:7px; border-radius:50%; margin-top:9px; background:transparent; }
  .pa .unread .dot { background:#C9A227; }
  .pa .note p { font-weight:500; font-size:15px; margin:0; }
  .pa .note:not(.unread) p { color:#AEBBCC; font-weight:400; }
  .pa .row { display:flex; align-items:center; gap:12px; min-height:49px; border-top:1px solid rgba(255,255,255,.13); }
  .pa .row .d { font-size:20px; font-weight:600; white-space:nowrap; margin-inline-start:auto; }
  .pa .row small { font-size:11px; color:#C9A227; white-space:nowrap; }
  .pa .row.slow small { color:#AEBBCC; }
  .pa .bars { display:flex; gap:6px; margin:12px 0 10px; }
  .pa .bars i { flex:1; height:3px; background:rgba(255,255,255,.13); }
  .pa .bars i.f { background:#C9A227; }
  .pa .state { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center;
    gap:22px; padding:64px 24px; min-height:60vh; }
  .pa .state svg { width:56px; height:56px; fill:none; stroke:#C9A227; stroke-width:.8; stroke-linecap:round; stroke-linejoin:round; }
  .pa .state h1 { font-size:23px; }
  .pa .step { display:flex; gap:16px; align-items:center; border-top:1px solid rgba(255,255,255,.13); padding:20px 0; }
  .pa .step svg { flex:none; width:32px; height:32px; fill:none; stroke:#C9A227; stroke-width:1.2; stroke-linecap:round; stroke-linejoin:round; }
  .pa-nav { position:fixed; inset-inline:0; bottom:0; display:flex; background:#071D35; border-top:1px solid rgba(255,255,255,.13);
    height:76px; z-index:20; }
  .pa-nav a { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px;
    color:#AEBBCC; text-decoration:none; font-size:12px; }
  .pa-nav a.cur { color:#C9A227; }
  .pa-nav svg { width:24px; height:24px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
  /* English is Manrope; the Arabic faces stay for the Arabic app */
  html[lang="en"] .pa { font-family: Manrope, "IBM Plex Sans Arabic", Tahoma, sans-serif; }
  html[lang="en"] .pa h1, html[lang="en"] .pa h2 { font-family: Manrope, serif; letter-spacing:-.01em; }

  .pa .screen { min-height:100%; display:flex; flex-direction:column; }
  .pa .phead { display:flex; align-items:center; gap:10px; padding:18px 20px 6px; }
  .pa .phead h1 { flex:1; margin:0; }
  .pa .pib { width:44px; height:44px; display:grid; place-items:center; color:#AEBBCC; background:none; border:0; cursor:pointer; padding:0; }
  .pa .pib svg { width:22px; height:22px; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
  html[dir="rtl"] .pa .pib.back svg { transform: scaleX(-1); }
  .pa .filter { display:flex; gap:24px; padding:0 20px; border-bottom:1px solid rgba(244,248,252,.16); }
  .pa .filter button { padding:9px 0 11px; color:#AEBBCC; background:none; border:0; border-bottom:2px solid transparent;
    font:inherit; cursor:pointer; margin-bottom:-1px; }
  .pa .filter button.sel { color:#C9A227; border-color:#C9A227; font-weight:600; }
  /* the rows sit under the filter and the "mark all" follows them; the empty space
     belongs to the screen, not to the list, or "mark all" drifts to the middle */
  .pa .nlist { flex:none; }
  .pa .nitem { display:flex; align-items:center; gap:14px; width:100%; padding:15px 20px; border:0;
    border-bottom:1px solid rgba(244,248,252,.16); background:none; color:inherit; font:inherit; text-align:start; cursor:pointer; }
  .pa .nitem > svg { width:22px; height:22px; flex:none; fill:none; stroke:#C9A227; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
  .pa .nitem .txt { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
  .pa .nitem .txt b { font-size:15px; font-weight:600; }
  .pa .nitem .txt small { font-size:13px; color:#AEBBCC; }
  .pa .nitem.read .txt b { font-weight:500; color:#D7E1EC; }
  .pa .nitem .meta { display:flex; flex-direction:column; align-items:flex-end; gap:8px; flex:none; }
  .pa .nitem .meta small { font-size:12px; color:#AEBBCC; white-space:nowrap; }
  .pa .nitem .udot { width:7px; height:7px; border-radius:50%; background:#C9A227; }
  .pa .nitem.read .udot { background:transparent; }
  .pa .markall { text-align:center; padding:6px 20px 2px; }
  .pa .markall button { background:none; border:0; color:#C9A227; font:inherit; font-weight:600;
    min-height:44px; padding:0 8px; cursor:pointer; }
  .pa .markall button:disabled { color:#7C8CA1; cursor:default; }
  .pa .nempty { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center;
    gap:12px; padding:40px 24px; text-align:center; }
  .pa .nempty > svg { width:52px; height:52px; fill:none; stroke:#C9A227; stroke-width:1.2; stroke-linecap:round; stroke-linejoin:round; }
  .pa .nempty p { color:#AEBBCC; max-width:290px; margin:0; }

  /* the hidden attribute has to win over the display below, or a closed panel covers the list */
  .pa .panel[hidden], .pa .scrim[hidden] { display:none; }
  .pa .panel { position:fixed; inset:0; z-index:30; background:#071D35; color:#fff;
    display:flex; flex-direction:column; overflow-y:auto; padding-bottom:96px; }
  .pa .set { display:flex; align-items:center; gap:12px; min-height:52px; padding:0 20px;
    border-bottom:1px solid rgba(244,248,252,.16); }
  .pa .set .lbl { flex:1; min-width:0; }
  .pa .set .lbl small { display:block; font-size:12px; color:#AEBBCC; }
  .pa .set.master { min-height:74px; }
  .pa .set.master .lbl { font-weight:700; }
  .pa .psec { padding:22px 20px 4px; color:#AEBBCC; font-size:16px; }
  .pa .quiet { display:flex; align-items:center; gap:10px; padding:12px 20px 18px; color:#AEBBCC; }
  .pa .quiet b { color:#F4F8FC; font-weight:600; }
  .pa .sw { width:44px; height:26px; border-radius:13px; padding:3px; display:flex; flex:none;
    background:#3A4C63; border:0; cursor:pointer; }
  .pa .sw i { width:20px; height:20px; border-radius:50%; background:#F4F8FC; display:block; }
  .pa .sw.on { background:#C9A227; justify-content:flex-end; }
  html body .pa .gold { display:inline-flex; align-items:center; justify-content:center; background:#C9A227;
    color:#071D35; font:inherit; font-weight:700; border:0; border-radius:10px; min-height:50px; cursor:pointer; }
  html body .pa .gold.wide { align-self:stretch; margin:16px 20px 0; }
  .pa .scrim { position:fixed; inset:0; z-index:40; background:rgba(2,9,18,.62);
    display:flex; align-items:flex-end; overflow-y:auto; }
  .pa .sheet { width:100%; background:#0B2946; border-radius:24px 24px 0 0;
    padding:18px 20px calc(10px + env(safe-area-inset-bottom, 0px));
    display:flex; flex-direction:column; align-items:center; text-align:center; gap:6px; }
  .pa .sheet .circle { width:60px; height:60px; border-radius:50%; background:#C9A227; color:#071D35;
    display:grid; place-items:center; }
  .pa .sheet .circle svg { width:28px; height:28px; fill:none; stroke:#071D35; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
  .pa .sheet h2 { font-size:22px; margin:8px 0 0; }
  .pa .sheet p { color:#AEBBCC; font-size:13.5px; line-height:1.5; max-width:330px; margin:0; }
  .pa .sheet .gold { width:100%; margin-top:8px; }
  .pa .sheet .ghost { background:none; border:0; color:#AEBBCC; min-height:44px; font:inherit; cursor:pointer; padding:0 10px; }
  /* the design pins the install banner above the bottom nav: it is not a row in the list */
  .pa .banner { position:fixed; inset-inline:0; bottom:76px; z-index:15;
    display:flex; align-items:center; gap:10px; padding:12px 20px; background:#0B2946;
    border-top:1px solid rgba(244,248,252,.16); }
  .pa .screen.with-banner { padding-bottom:72px; }
  .pa .banner .logo { width:38px; height:38px; flex:none; border-radius:9px; background:#071D35;
    border:1px solid rgba(244,248,252,.16); color:#C9A227; display:grid; place-items:center;
    font:800 20px Manrope, sans-serif; }
  .pa .banner .bt { flex:1; min-width:0; }
  .pa .banner b { display:block; font-size:13px; font-weight:600; }
  .pa .banner small { font-size:12px; color:#AEBBCC; }
  .pa .banner .go { background:none; border:0; color:#C9A227; font:inherit; font-weight:700;
    min-height:44px; padding:0 4px; cursor:pointer; }
  .pa .iosline { padding:16px 20px 6px; color:#AEBBCC; }
  .pa .pstep { display:flex; align-items:center; gap:14px; padding:20px; border-top:1px solid rgba(244,248,252,.16); }
  .pa .pstep .no { color:#C9A227; font-weight:700; font-size:20px; width:18px; flex:none; }
  .pa .pstep b { flex:1; font-weight:600; }
  .pa .pstep svg { width:22px; height:22px; flex:none; fill:none; stroke:#AEBBCC; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
  .pa .pnote { margin:20px; padding:14px 16px; background:#0B2946; border-inline-start:3px solid #C9A227; font-size:14px; }
  `;

  const ICON = {
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    perf: '<path d="M4 4v16h16M7 15l4-4 3 2 5-6"/>',
    bell: '<path d="M6 17V11a6 6 0 0112 0v6l2 1H4zM10 21h4"/>',
    coach: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-9 15-9 16 0"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    warn: '<path d="M12 3l10 18H2zM12 10v5M12 18v.1"/>',
    off: '<path d="M3 9c5-5 13-5 18 0M7 13c3-3 7-3 10 0M12 18v.1M4 3l16 18"/>',
    share: '<path d="M12 15V3M8 7l4-4 4 4M7 10H5v11h14V10h-2"/>',
    add: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
    mail: '<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>',
    card: '<path d="M3 6h18v12H3zM3 10h18M6 15h4"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    cal: '<path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
    news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 8h3v9a2 2 0 0 1-2 2M7 9h7M7 13h7"/>',
    gear: '<path d="M4 7h7M15 7h5M4 17h5M13 17h7M13 4v6M9 14v6"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name] || ''}</svg>`;

  const nav = (cur) => `<nav class="pa-nav" aria-label="التنقّل">
    <a href="#/children" class="${cur === 'home' ? 'cur' : ''}">${svg('home')}${esc(W().home)}</a>
    <a href="#/perf" class="${cur === 'perf' ? 'cur' : ''}">${svg('perf')}${esc(W().perf)}</a>
    <a href="#/coach" class="${cur === 'coach' ? 'cur' : ''}">${svg('coach')}${esc(W().coachTab)}</a>
    <a href="#/notif" class="${cur === 'notif' ? 'cur' : ''}">${svg('bell')}${esc(W().notif)}</a>
  </nav>`;

  function state(name, title, action) {
    return `<div class="pa"><style>${css}</style><div class="state">
      ${svg(name)}<h1>${esc(title)}</h1>${action || ''}</div></div>`;
  }

  function renderHome(data, ctx = {}) {
    const w = W();
    const card = data.card;
    if (!card || !card.swimmer) {
      return state('user', w.noSwimmer, `<a class="btn" href="#/notif">${esc(w.contactClub)}</a>`);
    }
    const s = card.swimmer;
    const now = ctx.now || new Date();
    const sub = card.subscription || (card.subscriptions || [])[0] || null;
    const split = attendanceSplit(card.attendance, now);
    const last30 = (card.attendance || []).filter((r) => {
      const cut = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
      return String(r.session_date).slice(0, 10) >= iso(cut);
    });
    const lastNote = (data.messages || [])[0] || null;
    const remaining = sub ? Math.max(0, Number(sub.sessions_total) - Number(sub.sessions_used)) : null;
    const ended = sub && sub.ends_on ? dmy(sub.ends_on) : null;
    const endedPast = sub && sub.ends_on ? String(sub.ends_on).slice(0, 10) < iso(now) : false;
    // the sessions are paid for: a package that ended by date still holds a session
    // while there is balance left. Only an ended package with nothing left has no next one.
    const spent = endedPast && remaining !== null && remaining <= 0;
    const next = spent ? null : nextSession(card.groups, now);

    return `<div class="pa"><style>${css}</style><div class="body">
      <header class="top"><h1><bdi>${esc(String(s.full_name || '').split(' ')[0])}</bdi></h1><span class="brand">AQUANEX</span></header>
      <div class="hero">
        <p class="sm">${esc(w.nextSession)}</p>
        ${next ? `<div class="time"><bdi dir="ltr">${esc(hhmm(next.slot.starts_at))}</bdi><span>${esc(ampm(next.slot.starts_at))}</span></div>
          <h2>${esc(dayName(new Date(`${next.date}T12:00:00`).getDay()))} <bdi>${esc(dmy(next.date))}</bdi></h2>
          <p class="sm">${esc(next.group.name || '')}${(next.group.branch || next.group.branch_en) ? ` · ${esc(isEn() ? (next.group.branch_en || next.group.branch) : next.group.branch)}` : ''}${next.group.coach ? ` · ${esc(w.coach)} ${esc(next.group.coach)}` : ''}</p>`
    : `<p class="sm">${esc(spent ? w.noNext : w.noTimes)}</p>`}
      </div>
      ${sub ? `<div class="sec alert">
        <p>${esc(endedPast ? w.subEnded : w.subEnded)} <bdi>${esc(ended || '')}</bdi></p>
        <a class="btn" href="#/store">${esc(w.renew)}</a>
      </div>` : ''}
      <div class="sec duo">
        <div>
          <svg width="70" height="70" viewBox="0 0 78 78" role="img" aria-label="${esc(`${w.attended} ${last30.filter((r) => r.status === 'present').length} ${w.of} ${last30.length}`)}">
            <circle cx="39" cy="39" r="34" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="4"/>
            <circle cx="39" cy="39" r="34" fill="none" stroke="#C9A227" stroke-width="4"
              stroke-dasharray="${(213.6 * (last30.length ? last30.filter((r) => r.status === 'present').length / last30.length : 0)).toFixed(1)} 213.6" transform="rotate(-90 39 39)"/>
            <text x="39" y="46" text-anchor="middle" fill="#fff" font-size="18" direction="ltr">${last30.filter((r) => r.status === 'present').length}/${last30.length}</text>
          </svg>
          <p style="white-space:nowrap">${esc(w.attended)} ${last30.filter((r) => r.status === 'present').length} ${esc(w.of)} ${last30.length}<br><span class="sm">${esc(w.last30)}</span></p>
        </div>
        <div>
          <p class="sm">${esc(w.balance)}</p>
          <p class="big" style="display:flex;align-items:baseline;gap:16px;padding-inline-start:2px"><span>${esc(w.remaining)}</span><bdi dir="ltr">${remaining === null ? '—' : remaining}</bdi></p>
          <p class="sm">${esc(w.of)} ${sub ? esc(sub.sessions_total) : '—'}</p>
        </div>
      </div>
      ${lastNote ? `<div class="sec"><p class="sm">${esc(w.lastNote)}</p><p>${esc(lastNote.subject || lastNote.body || '')}</p></div>` : ''}
    </div>${nav('home')}</div>`;
  }

  function renderPerf(data, ctx = {}) {
    const w = W();
    const card = data.card;
    if (!card || !card.swimmer) return state('user', w.noSwimmer, `<a class="btn" href="#/children">${esc(w.backHome)}</a>`);
    const now = ctx.now || new Date();
    const times = bestTimes(data.marks, now);
    if (!times.length) return state('clock', w.noTimes, `<a class="btn" href="#/children">${esc(w.backHome)}</a>`);
    const split = attendanceSplit(card.attendance, now);
    const faster = times.filter((x) => x.delta !== null && x.delta < 0).length;
    const compared = times.filter((x) => x.delta !== null).length;
    const name = String(card.swimmer.full_name || '').split(' ')[0];
    const from = split.cutIso, to = iso(now);
    const passed = (data.assessments || []).filter((a) => a.decision === 'up').length;
    // the denominator is the club's own level list. With none on file there is no progress
    // to report, and a made-up "0 من 6" would be a number nobody measured.
    const levels = (data.levels || []).length;
    const nextStep = (data.assessments || []).find((a) => a.decision === 'stay');

    return `<div class="pa"><style>${css}</style><div class="body">
      <header class="top"><h1>${esc(w.perfTitle)}</h1></header>
      <p class="sm">${esc(w.from)} <bdi>${esc(dmy(from))}</bdi> ${esc(w.to)} <bdi>${esc(dmy(to))}</bdi><br>${esc(w.compareNote)}</p>
      <h2 style="font-size:22px;margin:14px 0 12px">${compared ? esc(String(w.fasterIn).replace('{name}', name).replace('{n}', String(faster)).replace('{m}', String(compared))) : esc(w.noCompare)}</h2>
      <p class="sm" style="padding-bottom:4px">${esc(w.bestTime)}</p>
      ${times.map((x) => `<div class="row ${x.delta !== null && x.delta > 0 ? 'slow' : ''}">
        <span>${esc(w.strokes[x.stroke] || x.stroke)} ${esc(x.distance)} ${esc(w.m)}</span>
        <bdi class="d" dir="ltr">${esc(clock(x.now))}</bdi>
        ${x.delta === null ? '<small></small>' : `<small>${esc(x.delta < 0 ? w.faster : w.slower)} <bdi>${esc(Math.abs(x.delta).toFixed(2))}</bdi> ${esc(w.sec)}</small>`}
      </div>`).join('')}
      <div class="sec">
        <h2>${esc(w.attendance)}</h2>
        <div class="duo" style="margin-top:4px">
          <div style="display:block"><p class="big g"><bdi dir="ltr">${split.last.pct === null ? '—' : split.last.pct + '%'}</bdi></p>
            <p class="sm">${esc(w.lastSix)}<br>${esc(w.attended)} ${split.last.present} ${esc(w.of)} ${split.last.total}</p></div>
          <div><p class="big"><bdi dir="ltr">${split.prev.pct === null ? '—' : split.prev.pct + '%'}</bdi></p>
            <p class="sm">${esc(w.prevSix)}${split.prev.total ? `<br>${esc(w.attended)} ${split.prev.present} ${esc(w.of)} ${split.prev.total}` : ''}</p></div>
        </div>
      </div>
      <div class="sec">
        <h2>${esc(w.progress)}</h2>
        ${levels && (data.assessments || []).length ? `<div class="bars">${Array.from({ length: levels }).map((_, i) => `<i class="${i < passed ? 'f' : ''}"></i>`).join('')}</div>
        <p>${esc(String(w.mastered).replace('{n}', String(passed)).replace('{m}', String(levels)))}</p>
        ${nextStep && nextStep.note ? `<p class="sm">${esc(w.nextStep)}: ${esc(nextStep.note)}</p>` : ''}`
    : `<p class="sm">${esc(w.noSkills)}</p>`}
      </div>
    </div>${nav('perf')}</div>`;
  }

  // ---- the notification screens: the list, its switches, the permission, the install ----
  const EN = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en');
  const KIND_ICON = { message:'mail', subscription:'card', payment:'card', attendance:'check', attendance_makeup:'check',
    reminder:'cal', link:'link', news:'news' };
  const kindLabel = (k, w) => ({
    message: w.kMessage, subscription: w.kSubscription, payment: w.kSubscription,
    attendance: w.kAttendance, attendance_makeup: w.kAttendance, reminder: w.kReminder, link: w.kLink, news: w.kNews,
  }[k] || '');

  function relDay(at, now) {
    const w = W();
    const d = new Date(at);
    const n = now || new Date();
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(n) - day(d)) / 86400000);
    if (!isFinite(diff) || diff <= 0) return w.today;
    if (diff === 1) return w.yesterday;
    return String(w.daysAgo).replace('{n}', String(diff));
  }

  // A row is the kind's icon, the words the club wrote, and how long ago it arrived.
  //
  // Two different things sit in a row and only one of them is translated. The label
  // and the description are the app's own text, so they follow the language the parent
  // is reading. What the club actually wrote (a message's subject and its body) stays
  // in the club's words: an English screen showing an Arabic sentence the academy sent
  // is honest; an English screen showing an Arabic label is a bug.
  function notifRow(n, w, now) {
    const en = EN();
    const label = kindLabel(n.kind, w);
    let title;
    let body;
    if (n.kind === 'message') {
      title = label;
      const subject = n.title || '';
      // the trigger writes a placeholder subject when the academy left it empty;
      // that placeholder is our text, so it never stands in for the message itself
      const placeholder = subject === 'رسالة من الأكاديمية' || subject === 'Message from the academy';
      body = placeholder ? (n.body || '') : subject;
    } else {
      // a kind whose English words are missing still gets an English label, never
      // the Arabic title: the label is ours, the title is data
      title = en ? (n.title_en || label) : (n.title || label);
      body = (en ? (n.body_en || '') : (n.body || ''));
    }
    return `<button class="nitem ${n.read_at ? 'read' : ''}" data-id="${esc(n.id)}" data-route="${esc(n.route || '#/notif')}">
      ${svg(KIND_ICON[n.kind] || 'bell')}
      <span class="txt"><b>${esc(title)}</b>${body ? `<small>${esc(body)}</small>` : ''}</span>
      <span class="meta"><small>${esc(relDay(n.created_at, now))}</small><span class="udot"></span></span>
    </button>`;
  }

  const pushReady = () => typeof Push !== 'undefined' && Push.supported();
  const installed = () => typeof Push !== 'undefined' && Push.isStandalone();
  const installSeen = () => { try { return localStorage.getItem('aquanex.installSeen') === '1'; } catch (e) { return false; } };

  function prefsPanel(data, w) {
    const p = data.prefs || { push_enabled: true, kinds: {} };
    const kinds = p.kinds || {};
    const on = (k) => kinds[k] !== false;
    const rows = [
      ['message', w.kMessage],
      ['subscription,payment', w.kSubscription],
      ['attendance', w.kAttendance],
      ['reminder', w.kReminder],
      ['link', w.kLink],
      ['news', w.kNews],
    ];
    return `<div class="panel" id="pa-prefs" hidden>
      <header class="phead"><button class="pib back" id="pa-prefs-back" aria-label="${esc(w.backHome)}">${svg('back')}</button>
        <h1>${esc(w.notifSettings)}</h1></header>
      <div class="set master"><span class="lbl">${esc(w.pushBrowser)}<small>${esc(w.savesInstantly)}</small></span>
        <button class="sw ${p.push_enabled === false ? '' : 'on'}" id="pa-push" data-push="1" role="switch"
          aria-checked="${p.push_enabled === false ? 'false' : 'true'}"><i></i></button></div>
      <div class="psec">${esc(w.kindsLabel)}</div>
      ${rows.map(([ks, label]) => {
        const yes = ks.split(',').every(on);
        return `<div class="set"><span class="lbl">${esc(label)}</span>
          <button class="sw ${yes ? 'on' : ''}" data-kinds="${ks}" role="switch" aria-checked="${yes ? 'true' : 'false'}"><i></i></button></div>`;
      }).join('')}
      <div class="psec">${esc(w.quiet)}</div>
      <div class="quiet"><span>${esc(w.quietLine)}</span></div>
    </div>`;
  }

  function askSheet(w) {
    return `<div class="scrim" id="pa-ask" hidden><div class="sheet">
      <div class="circle">${svg('bell')}</div>
      <h2>${esc(w.stayInLoop)}</h2>
      <p>${esc(w.permissionBody)}</p>
      <button class="gold" id="pa-ask-on">${esc(w.turnOn)}</button>
      <button class="ghost" id="pa-ask-off">${esc(w.notNow)}</button>
    </div></div>`;
  }

  function installPanel(w) {
    const one = EN() ? '1' : '١';
    const two = EN() ? '2' : '٢';
    return `<div class="panel" id="pa-install" hidden>
      <header class="phead"><button class="pib back" id="pa-install-back" aria-label="${esc(w.backHome)}">${svg('back')}</button>
        <h1>${esc(w.installScreen)}</h1></header>
      <p class="iosline">${esc(w.iphoneOnly)}</p>
      <div class="pstep"><span class="no">${one}</span><b>${esc(w.step1)}</b>${svg('share')}</div>
      <div class="pstep"><span class="no">${two}</span><b>${esc(w.step2)}</b>${svg('add')}</div>
      <p class="pnote">${esc(w.iosNote)}</p>
      <button class="gold wide" id="pa-install-done">${esc(w.doneBtn)}</button>
    </div>`;
  }

  function renderNotif(data, ctx = {}) {
    const w = W();
    const now = ctx.now || new Date();
    const rows = data.notifications || [];
    const unread = rows.filter((n) => !n.read_at).length;
    const showBanner = pushReady() && !installed() && !installSeen();
    const banner = showBanner ? `<div class="banner">
      <span class="logo">A</span>
      <span class="bt"><b>${esc(w.installBannerTitle)}</b><small>${esc(w.installBannerSub)}</small></span>
      <button class="go" id="pa-install-open">${esc(w.installCta)}</button>
    </div>` : '';
    const body = rows.length
      ? `<div class="nlist" id="pa-list">${rows.map((n) => notifRow(n, w, now)).join('')}</div>
         <div class="markall"><button id="pa-readall" ${unread ? '' : 'disabled'}>${esc(w.markAll)}</button></div>`
      : `<div class="nempty">${svg('bell')}<h2>${esc(w.notifEmpty)}</h2><p>${esc(w.notifEmptySub)}</p>
         <button class="btn" id="pa-refresh" style="min-height:44px">${esc(w.refresh)}</button></div>`;
    return `<div class="pa"><style>${css}</style><div class="screen${showBanner ? ' with-banner' : ''}">
      <header class="phead"><h1>${esc(w.notifTitle)}</h1>
        <button class="pib" id="pa-open-prefs" aria-label="${esc(w.notifSettings)}">${svg('gear')}</button></header>
      <div class="filter">
        <button class="sel" data-f="all">${esc(w.filterAll)}</button>
        <button data-f="unread">${esc(w.filterUnread)}</button>
      </div>
      ${body}${banner}
    </div>${nav('notif')}${prefsPanel(data, w)}${askSheet(w)}${installPanel(w)}</div>`;
  }

  function renderOffline() { return state('off', W().offline, `<p class="sm">${esc(W().lastUpdate)}: ${esc(dmy(iso(new Date())))}</p>`); }
  function renderError() { return state('warn', W().loadFailed, `<button class="btn" onclick="location.reload()">${esc(W().retry)}</button>`); }

  function renderInstall() {
    const w = W();
    return `<div class="pa"><style>${css}</style>${installPanel(w).replace(' hidden>', '>')}</div>`;
  }

  function render(data, ctx = {}) {
    const screen = ctx.screen || 'home';
    if (screen === 'offline') return renderOffline();
    if (screen === 'error') return renderError();
    if (screen === 'install') return renderInstall();
    if (screen === 'perf') return renderPerf(data, ctx);
    if (screen === 'notif') return renderNotif(data, ctx);
    return renderHome(data, ctx);
  }

  function mount(view, data, ctx = {}) {
    const API = (ctx && ctx.API) || (typeof window !== 'undefined' ? window.API : null);
    const refresh = (ctx && ctx.refresh) || (() => { location.hash = '#/notif'; });
    const $ = (sel) => view.querySelector(sel);
    const all = (sel) => Array.from(view.querySelectorAll(sel));

    // the worker is what makes the app installable and what receives a push
    if (typeof Push !== 'undefined') Push.register();

    // the install screen
    const install = $('#pa-install');
    const openInstall = () => { if (install) install.hidden = false; };
    const closeInstall = () => { if (install) install.hidden = true; };
    const bannerGo = $('#pa-install-open');
    if (bannerGo) bannerGo.addEventListener('click', async () => {
      const done = typeof Push !== 'undefined' && Push.canInstall() ? await Push.install() : { ok: false };
      // Android has its own prompt; the iPhone gets the steps, because Safari has none
      if (!done.ok) openInstall();
      else { try { localStorage.setItem('aquanex.installSeen', '1'); } catch (e) { /* private */ } refresh(); }
    });
    const installBack = $('#pa-install-back');
    if (installBack) installBack.addEventListener('click', closeInstall);
    const installDone = $('#pa-install-done');
    if (installDone) installDone.addEventListener('click', () => {
      try { localStorage.setItem('aquanex.installSeen', '1'); } catch (e) { /* private mode */ }
      closeInstall();
      refresh();
    });

    // the switches
    const prefs = $('#pa-prefs');
    const openPrefs = () => { if (prefs) prefs.hidden = false; };
    const closePrefs = () => { if (prefs) prefs.hidden = true; };
    const gear = $('#pa-open-prefs');
    if (gear) gear.addEventListener('click', openPrefs);
    const back = $('#pa-prefs-back');
    if (back) back.addEventListener('click', closePrefs);

    all('#pa-prefs [data-kinds]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!API || !API.saveNotificationPrefs) return;
      const keys = String(btn.getAttribute('data-kinds')).split(',');
      const next = !btn.classList.contains('on');
      btn.classList.toggle('on', next);
      btn.setAttribute('aria-checked', next ? 'true' : 'false');
      const kinds = {};
      keys.forEach((k) => { kinds[k] = next; });
      try { await API.saveNotificationPrefs({ kinds }); }
      catch (e) { btn.classList.toggle('on', !next); btn.setAttribute('aria-checked', next ? 'false' : 'true'); }
    }));
    const master = $('#pa-push');
    if (master) master.addEventListener('click', async () => {
      if (!API || !API.saveNotificationPrefs) return;
      const next = !master.classList.contains('on');
      master.classList.toggle('on', next);
      master.setAttribute('aria-checked', next ? 'true' : 'false');
      try {
        await API.saveNotificationPrefs({ push_enabled: next });
        if (next && typeof Push !== 'undefined' && Push.permission() !== 'granted') {
          const r = await Push.enable(API);
          if (!r.ok) {
            master.classList.remove('on');
            master.setAttribute('aria-checked', 'false');
            await API.saveNotificationPrefs({ push_enabled: false });
            if (r.reason === 'install-first') openInstall();
            else if (r.reason !== 'granted') openAsk();
          }
        } else if (!next && typeof Push !== 'undefined') {
          await Push.disable(API);
        }
      } catch (e) { /* the switch keeps the state the server has */ }
    });

    // the permission sheet: only while the phone has never been asked
    const ask = $('#pa-ask');
    function openAsk() { if (ask) ask.hidden = false; }
    function closeAsk() { if (ask) ask.hidden = true; }
    const askOn = $('#pa-ask-on');
    if (askOn) askOn.addEventListener('click', async () => {
      if (typeof Push === 'undefined') return closeAsk();
      const r = await Push.enable(API);
      closeAsk();
      try { localStorage.setItem('aquanex.pushAsked', '1'); } catch (e) { /* private */ }
      if (r.reason === 'install-first') openInstall();
      else if (r.ok) refresh();
    });
    const askOff = $('#pa-ask-off');
    if (askOff) askOff.addEventListener('click', () => {
      closeAsk();
      try { localStorage.setItem('aquanex.pushAsked', '1'); } catch (e) { /* private */ }
    });
    if (pushReady() && Push.canReceive() && Push.permission() === 'default') {
      let asked = false;
      try { asked = localStorage.getItem('aquanex.pushAsked') === '1'; } catch (e) { asked = false; }
      if (!asked) openAsk();
    }
    // already allowed on this phone: make sure the club's server has the endpoint
    if (pushReady() && API) Push.sync(API);

    // the filter: both tabs are the same rows, the unread one hides the read ones
    const items = () => all('.nitem');
    all('.filter button').forEach((btn) => btn.addEventListener('click', () => {
      all('.filter button').forEach((b) => b.classList.toggle('sel', b === btn));
      const want = btn.getAttribute('data-f');
      items().forEach((row) => { row.style.display = want === 'unread' && row.classList.contains('read') ? 'none' : ''; });
    }));

    // a row opens the screen it is about, and is read from then on
    items().forEach((row) => row.addEventListener('click', async () => {
      const id = row.getAttribute('data-id');
      const route = row.getAttribute('data-route') || '#/notif';
      row.classList.add('read');
      if (API && API.markNotificationsRead) API.markNotificationsRead([id]).catch(() => null);
      if (route && route !== location.hash) location.hash = route; else refresh();
    }));

    const readAll = $('#pa-readall');
    if (readAll) readAll.addEventListener('click', async () => {
      if (!API || !API.markNotificationsRead) return;
      readAll.disabled = true;
      await API.markNotificationsRead().catch(() => null);
      items().forEach((row) => row.classList.add('read'));
    });
    const again = $('#pa-refresh');
    if (again) again.addEventListener('click', refresh);

    // a notification tapped while the app was open: the worker asks for that screen
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        const d = e.data || {};
        if (d.type === 'aquanex-route' && typeof d.route === 'string') location.hash = d.route;
        if (d.type === 'aquanex-resubscribe' && API) Push.enable(API).catch(() => null);
      });
    }
  }

  return { render, mount, nextSession, attendanceSplit, bestTimes, _clock: clock };
})();

if (typeof window !== 'undefined') window.ParentApp = ParentApp;
if (typeof module !== 'undefined' && module.exports) module.exports = ParentApp;
