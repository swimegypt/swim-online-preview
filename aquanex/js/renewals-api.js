// AQUANEX — bulk renewal: who is due, and one call that renews the selected rows.
//
// A renewal is a new period plus its payment, written by the database in one
// transaction per subscription. The screen never writes a subscription itself.

const RenewalsAPI = (() => {
  const orgId = () => API.state.org && API.state.org.id;
  const DAY = 864e5;

  function iso(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // the same rows the office would hunt for by hand: nothing left, or ending soon
  // one row per swimmer: the subscription that is actually current.
  // A renewal creates a newer row, so the renewed one drops off the list by itself;
  // a swimmer whose current package is still running never shows up here.
  function dueList(swimmers, withinDays, prices) {
    const soon = iso(new Date(Date.now() + (Number(withinDays) || 7) * DAY));
    const today = iso(new Date());
    const rows = [];
    for (const s of swimmers || []) {
      const subs = (s.subscriptions || [])
        .filter((x) => ['active', 'expired'].includes(x.status))
        .sort((a, b) => String(b.starts_on || '').localeCompare(String(a.starts_on || ''))
          || String(b.id).localeCompare(String(a.id)));
      const sub = subs[0];                       // the current one, never an older period
      if (!sub) continue;
      const left = Math.max(Number(sub.sessions_total || 0) - Number(sub.sessions_used || 0), 0);
      const endsOn = sub.ends_on || null;
      const finished = left === 0 || sub.status === 'expired';
      const endingSoon = !!(endsOn && endsOn <= soon);
      if (!finished && !endingSoon) continue;
      const pkg = sub.packages || {};
      const price = (prices && prices[sub.package_id] != null) ? Number(prices[sub.package_id]) : Number(pkg.price || 0);
      rows.push({
        subscriptionId: sub.id,
        swimmerId: s.id,
        swimmerName: s.full_name,
        guardian: ((s.guardianList || [])[0] || {}).full_name || '',
        packageId: sub.package_id,
        packageName: pkg.name || '',
        price,
        sessionsTotal: Number(sub.sessions_total || 0),
        left,
        endsOn,
        status: sub.status,
        overdue: !!(endsOn && endsOn < today) || left === 0,
      });
    }
    // the ones that already ran out first, then the nearest end date
    return rows.sort((a, b) => (b.overdue - a.overdue)
      || String(a.endsOn || '9999').localeCompare(String(b.endsOn || '9999'))
      || String(a.swimmerName).localeCompare(String(b.swimmerName)));
  }

  async function renew(items) {
    const { data, error } = await API.sb.rpc('renew_subscriptions', {
      p_org: orgId(),
      p_items: items.map((i) => ({
        subscription_id: i.subscriptionId,
        amount: i.amount === '' || i.amount == null ? null : Number(i.amount),
        starts_on: i.startsOn || null,
        method: i.method || 'cash',
        note: i.note || null,
      })),
    });
    if (error) throw error;
    return data || { renewed: 0, failed: 0, total: 0, items: [] };
  }

  async function history(limit = 60) {
    const { data, error } = await API.sb.from('renewal_items')
      .select('id,subscription_id,swimmer_id,status,reason,amount,at,new_subscription_id,payment_id,swimmers(full_name)')
      .eq('org_id', orgId()).order('at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  }

  return { dueList, renew, history, iso };
})();
