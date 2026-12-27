// AQUANEX — the store's data layer. Products, sales and stock movements.
//
// A sale is not written here row by row: the database function store_sell writes the
// sale, the payment and the stock move in one transaction, so a half-sale cannot
// exist. Reading is plain table reads, and the policies decide who sees what.

const StoreAPI = (() => {
  const orgId = () => API.state.org && API.state.org.id;

  // a key derived from what is being saved: a double tap is the same request
  function productKey(prefix, parts) {
    const seed = parts.map((x) => (x === null || x === undefined ? '' : String(x))).join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return `${prefix}-${(h >>> 0).toString(36)}`;
  }

  function productRefused(data, fallback) {
    const code = (data && data.error && data.error.code) || fallback;
    const err = new Error(code);
    err.code = code;
    return err;
  }

  async function products() {
    const { data, error } = await API.sb.from('products')
      .select('id,org_id,name,name_en,image_url,price,stock,low_stock_at,is_active,archived_at,created_at,updated_at')
      .eq('org_id', orgId())
      .order('is_active', { ascending: false })
      .order('name');
    if (error) throw error;
    return data || [];
  }

  // the shelf is written through the layer: one operation, validated and recorded
  async function addProduct(payload) {
    const { data, error } = await API.sb.rpc('api_add_product', {
      p_org: orgId(),
      p_name: payload.name,
      p_name_en: payload.name_en || null,
      p_image_url: payload.image_url || null,
      p_price: Number(payload.price),
      p_stock: payload.stock || 0,
      p_low_stock_at: payload.low_stock_at == null ? 3 : Number(payload.low_stock_at),
      p_key: productKey('ap', [payload.name, payload.price, payload.stock || 0]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw productRefused(data, 'save_failed');
    return data.data || {};
  }

  async function updateProduct(id, patch) {
    const { data, error } = await API.sb.rpc('api_update_product', {
      p_org: orgId(), p_product: id, p_patch: patch || {},
      p_key: productKey('up', [id, JSON.stringify(patch || {})]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw productRefused(data, 'save_failed');
    return data.data || {};
  }

  // archived, not deleted: the sales that mention it keep their product
  async function setProductActive(id, active) {
    const { data, error } = await API.sb.rpc('api_set_active', {
      p_org: orgId(), p_kind: 'product', p_entity: id, p_active: !!active,
      p_key: productKey('sa', ['product', id, !!active]),
    });
    if (error) throw error;
    if (!data || data.ok !== true) throw productRefused(data, 'save_failed');
    return data.data || {};
  }

  // the sale: one row in store_sales, one payment, one stock move — now through
  // the API layer, with a key derived from the sale so a double tap sells once
  async function sell({ productId, qty, method, soldOn, swimmerId, memberId, note }) {
    const seed = [productId, Number(qty) || 1, method || 'cash', soldOn || '', swimmerId || '', memberId || '', note || ''].join('|');
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const { data, error } = await API.sb.rpc('api_record_sale', {
      p_org: orgId(),
      p_product: productId,
      p_qty: Number(qty) || 1,
      p_method: method || 'cash',
      p_key: `sale-${(h >>> 0).toString(36)}`,
      p_sold_on: soldOn || null,
      p_swimmer: swimmerId || null,
      p_member: memberId || null,
      p_note: note || null,
    });
    if (error) throw error;
    if (!data || data.ok !== true) {
      const code = (data && data.error && data.error.code) || 'sale_failed';
      const refused = new Error(code);
      refused.code = code;
      throw refused;
    }
    return data.data || {};
  }

  // adding stock or correcting the count: the reason is kept, the number is explained
  async function stockMove({ productId, qty, kind, note }) {
    const { data, error } = await API.sb.rpc('store_stock_move', {
      p_org: orgId(),
      p_product: productId,
      p_qty: Number(qty) || 0,
      p_kind: kind || 'in',
      p_note: note || null,
    });
    if (error) throw error;
    return data || {};
  }

  async function sales(limit = 100) {
    const { data, error } = await API.sb.from('store_sales')
      .select('id,product_id,product_name,qty,unit_price,total,method,sold_on,swimmer_id,member_id,payment_id,note,created_at,sold_by,swimmers(full_name),org_members(full_name),payments(invoice_no)')
      .eq('org_id', orgId())
      .order('sold_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data || [];
  }

  async function moves(limit = 100) {
    const { data, error } = await API.sb.from('stock_moves')
      .select('id,product_id,kind,qty,stock_after,note,at,actor,products(name,name_en)')
      .eq('org_id', orgId())
      .order('at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data || [];
  }

  return { products, addProduct, updateProduct, setProductActive, sell, stockMove, sales, moves };
})();
