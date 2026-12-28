// Shared figurine pricing definitions for the Stripe setup scripts.
//
// Products carry the REGULAR price ($149 painted, $99 four-color). Sale pricing
// is a pair of fixed-ID coupons that createCheckoutSession applies server-side
// only inside the sale window (apps/functions/src/figurinePromo.ts), so checkout
// returns to regular prices on its own when the sale ends. Each coupon also
// stops being redeemable at the sale end as a backstop.

export const SALE_NAME = "Valentine's Day Sale";
// Feb 15, 2027 00:00 Central (CST, UTC-6): the first moment after the sale.
export const SALE_REDEEM_BY = Math.floor(Date.UTC(2027, 1, 15, 6, 0, 0) / 1000);

export const figurineOffers = [
  {
    key: "painted",
    secretName: "STRIPE_FIGURINE_PAINTED_PRICE_ID",
    sku: "figurine-chibi-152mm-painted-launch",
    name: "Custom 3D Printed Figurine (Painted & finished)",
    description:
      "6-inch hand-painted custom figurine with named base · Free shipping.",
    regularUnitAmount: 14900,
    coupon: { id: "valentines-2027-painted", amountOff: 2000 },
  },
  {
    key: "unpainted",
    secretName: "STRIPE_FIGURINE_UNPAINTED_PRICE_ID",
    sku: "figurine-chibi-152mm-4color-unpainted-launch",
    name: "Custom 3D Printed Figurine (4-color printed, unpainted)",
    description:
      "6-inch four-color 3D printed custom figurine with named base · Free shipping.",
    regularUnitAmount: 9900,
    coupon: { id: "valentines-2027-unpainted", amountOff: 4000 },
  },
];

async function findRegularPrice(stripe, productId, amount) {
  const prices = await stripe.prices.list({
    product: productId,
    active: true,
    limit: 100,
  });
  return (
    prices.data.find(
      (item) =>
        item.currency === "usd" &&
        item.unit_amount === amount &&
        item.type === "one_time",
    ) ?? null
  );
}

async function findCoupon(stripe, id) {
  try {
    return await stripe.coupons.retrieve(id);
  } catch (error) {
    if (error?.statusCode === 404 || error?.code === "resource_missing") {
      return null;
    }
    throw error;
  }
}

/**
 * Ensures, for one offer and an already-resolved product: the product
 * description, an active regular price, and the sale coupon. Returns ids and
 * what changed. With dryRun nothing is written.
 */
export async function ensureOfferPricing(stripe, { offer, product, environment, dryRun }) {
  const changes = [];
  let price = product
    ? await findRegularPrice(stripe, product.id, offer.regularUnitAmount)
    : null;
  let coupon = await findCoupon(stripe, offer.coupon.id);

  if (product && product.description !== offer.description) {
    changes.push("product description");
    if (!dryRun) {
      await stripe.products.update(product.id, { description: offer.description });
    }
  }

  if (!price) {
    changes.push(`regular price ${offer.regularUnitAmount}`);
    if (!dryRun && product) {
      price = await stripe.prices.create({
        product: product.id,
        currency: "usd",
        unit_amount: offer.regularUnitAmount,
        metadata: {
          app: "3dprintyou",
          sku: offer.sku,
          paintOption: offer.key,
          role: "regular",
          environment,
        },
      });
    }
  }

  if (!coupon) {
    changes.push(`coupon ${offer.coupon.id}`);
    if (!dryRun) {
      coupon = await stripe.coupons.create({
        id: offer.coupon.id,
        name: SALE_NAME,
        amount_off: offer.coupon.amountOff,
        currency: "usd",
        duration: "once",
        redeem_by: SALE_REDEEM_BY,
        metadata: { app: "3dprintyou", paintOption: offer.key, environment },
      });
    }
  } else if (
    coupon.amount_off !== offer.coupon.amountOff ||
    coupon.currency !== "usd" ||
    coupon.redeem_by !== SALE_REDEEM_BY
  ) {
    throw new Error(
      `Coupon ${offer.coupon.id} exists with different terms; Stripe coupons are immutable, so review it in the dashboard.`,
    );
  }

  return {
    key: offer.key,
    secretName: offer.secretName,
    productId: product?.id ?? "(missing product)",
    regularPriceId: price?.id ?? "(will-create)",
    couponId: coupon?.id ?? "(will-create)",
    changes,
  };
}
