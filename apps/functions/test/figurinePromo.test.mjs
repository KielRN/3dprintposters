import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  FIGURINE_SALE,
  figurineCheckoutPricing,
  isFigurineSaleActive,
} from "../lib/figurinePromo.js";

const ct = (iso) => new Date(`${iso}-06:00`);

test("painted sale coupon applies to the $149 regular price during the sale", () => {
  const pricing = figurineCheckoutPricing({
    paintOption: "painted",
    listCents: 14900,
    now: ct("2027-01-10T12:00:00"),
  });
  assert.equal(pricing.couponId, "valentines-2027-painted");
  assert.equal(pricing.discountCents, 2000);
  assert.equal(pricing.chargedCents, 12900);
  assert.equal(
    pricing.deliveryMessage,
    "Painted orders placed by Jan 23 arrive by Valentine's Day.",
  );
});

test("4-color sale coupon takes $40 off $99", () => {
  const pricing = figurineCheckoutPricing({
    paintOption: "unpainted",
    listCents: 9900,
    now: ct("2027-02-02T23:59:00"),
  });
  assert.equal(pricing.couponId, "valentines-2027-unpainted");
  assert.equal(pricing.chargedCents, 5900);
  assert.equal(
    pricing.deliveryMessage,
    "4-color orders placed by Feb 2 arrive by Valentine's Day.",
  );
});

test("after a finish's cutoff the sale still applies but promises no Valentine's delivery", () => {
  const pricing = figurineCheckoutPricing({
    paintOption: "painted",
    listCents: 14900,
    now: ct("2027-01-24T00:00:00"),
  });
  assert.equal(pricing.chargedCents, 12900);
  assert.equal(
    pricing.deliveryMessage,
    "Painted orders placed now arrive after Valentine's Day.",
  );
});

test("never discounts a stale price that is not the regular price", () => {
  const pricing = figurineCheckoutPricing({
    paintOption: "painted",
    listCents: 12900,
    now: ct("2027-01-10T12:00:00"),
  });
  assert.equal(pricing.couponId, null);
  assert.equal(pricing.chargedCents, 12900);
});

test("from Feb 15 checkout charges regular prices with no message", () => {
  const pricing = figurineCheckoutPricing({
    paintOption: "unpainted",
    listCents: 9900,
    now: ct("2027-02-15T00:00:00"),
  });
  assert.equal(isFigurineSaleActive(ct("2027-02-15T00:00:00")), false);
  assert.equal(isFigurineSaleActive(ct("2027-02-14T23:59:59")), true);
  assert.equal(pricing.couponId, null);
  assert.equal(pricing.chargedCents, 9900);
  assert.equal(pricing.deliveryMessage, null);
});

test("server schedule matches the web promo config", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const web = fs.readFileSync(
    path.resolve(here, "../../web/lib/promo.ts"),
    "utf8",
  );
  const expected = [
    FIGURINE_SALE.startsAt,
    FIGURINE_SALE.endsAt,
    FIGURINE_SALE.finishes.painted.deliveryCutoff,
    FIGURINE_SALE.finishes.unpainted.deliveryCutoff,
    `regularCents: ${FIGURINE_SALE.finishes.painted.regularCents}`,
    `saleCents: ${FIGURINE_SALE.finishes.painted.saleCents}`,
    `regularCents: ${FIGURINE_SALE.finishes.unpainted.regularCents}`,
    `saleCents: ${FIGURINE_SALE.finishes.unpainted.saleCents}`,
    `orderByLabel: "${FIGURINE_SALE.finishes.painted.orderByLabel}"`,
    `orderByLabel: "${FIGURINE_SALE.finishes.unpainted.orderByLabel}"`,
  ];
  for (const value of expected) {
    assert.ok(web.includes(value), `apps/web/lib/promo.ts is missing ${value}`);
  }
});
