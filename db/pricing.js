const PROMO_CODES = {
  LANE10: 0.10,
};
const FREE_SHIPPING_THRESHOLD = 3000;
const SHIPPING_FLAT_FEE = 199;

function computeTotals(store, cart) {
  let subtotal = 0;
  const items = cart.items.map((item) => {
    const product = store.products.find((p) => p.id === item.productId);
    const lineTotal = product.price * item.qty;
    subtotal += lineTotal;
    return {
      itemId: item.id,
      productId: item.productId,
      vendorId: product.vendorId || null,
      name: product.name,
      sku: product.sku,
      size: item.size,
      qty: item.qty,
      price: product.price,
      lineTotal,
    };
  });

  let discount = 0;
  if (cart.promo && PROMO_CODES[cart.promo]) {
    discount = Math.round(subtotal * PROMO_CODES[cart.promo]);
  }
  const afterDiscount = subtotal - discount;
  const shipping = subtotal === 0 || afterDiscount >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FLAT_FEE;
  const total = afterDiscount + shipping;

  return { items, subtotal, discount, shipping, total, promo: cart.promo || null };
}

module.exports = { computeTotals, PROMO_CODES };
