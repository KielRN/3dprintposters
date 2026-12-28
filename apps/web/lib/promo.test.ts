import { describe, expect, it } from "vitest";
import {
  deadlineShort,
  deliveryNote,
  formatCountdown,
  formatPrice,
  getPromoState,
} from "./promo";

const ct = (iso: string) => new Date(`${iso}-06:00`);

describe("getPromoState phases (Central time)", () => {
  it("before the painted cutoff: sale prices, both arrive by Valentine's, painted countdown", () => {
    const s = getPromoState(ct("2027-01-23T23:59:00"));
    expect(s.saleActive).toBe(true);
    expect(s.finishes.painted.priceCents).toBe(12900);
    expect(s.finishes.painted.saveCents).toBe(2000);
    expect(s.finishes.unpainted.priceCents).toBe(5900);
    expect(s.finishes.unpainted.saveCents).toBe(4000);
    expect(s.finishes.painted.arrivesByValentines).toBe(true);
    expect(s.finishes.unpainted.arrivesByValentines).toBe(true);
    expect(s.nextDeadline?.kind).toBe("painted-delivery");
    expect(s.recommendedFinish).toBe("painted");
    expect(s.fromCents).toBe(5900);
  });

  it("Jan 24 to Feb 2: painted misses Valentine's, 4-color recommended", () => {
    const s = getPromoState(ct("2027-01-24T00:00:00"));
    expect(s.finishes.painted.arrivesByValentines).toBe(false);
    expect(s.finishes.unpainted.arrivesByValentines).toBe(true);
    expect(s.nextDeadline?.kind).toBe("unpainted-delivery");
    expect(s.nextDeadline?.at.toISOString()).toBe("2027-02-03T06:00:00.000Z");
    expect(s.recommendedFinish).toBe("unpainted");
    expect(deliveryNote(s.finishes.painted)).toBe("Arrives after Valentine's Day");
    expect(deliveryNote(s.finishes.unpainted)).toBe(
      "Order by Feb 2 for Valentine's delivery"
    );
  });

  it("Feb 3 to Feb 14: still on sale, countdown to the sale end, painted default", () => {
    const s = getPromoState(ct("2027-02-14T23:59:59"));
    expect(s.saleActive).toBe(true);
    expect(s.finishes.unpainted.arrivesByValentines).toBe(false);
    expect(s.nextDeadline?.kind).toBe("sale-end");
    expect(s.recommendedFinish).toBe("painted");
  });

  it("from Feb 15: regular prices, no deadline, no delivery note", () => {
    const s = getPromoState(ct("2027-02-15T00:00:00"));
    expect(s.saleActive).toBe(false);
    expect(s.finishes.painted.priceCents).toBe(14900);
    expect(s.finishes.unpainted.priceCents).toBe(9900);
    expect(s.finishes.painted.saveCents).toBe(0);
    expect(s.nextDeadline).toBeNull();
    expect(deliveryNote(s.finishes.unpainted)).toBeNull();
    expect(s.fromCents).toBe(9900);
  });

  it("before the start: regular prices", () => {
    const s = getPromoState(ct("2026-12-27T23:59:59"));
    expect(s.saleActive).toBe(false);
    expect(s.finishes.painted.priceCents).toBe(14900);
  });
});

describe("deadlineShort", () => {
  it("follows the next real deadline", () => {
    expect(deadlineShort(getPromoState(ct("2027-01-10T12:00:00")))).toBe(
      "Order by Jan 23 for Feb 14"
    );
    expect(deadlineShort(getPromoState(ct("2027-01-30T12:00:00")))).toBe(
      "4-color by Feb 2 for Feb 14"
    );
    expect(deadlineShort(getPromoState(ct("2027-02-10T12:00:00")))).toBe("Ends Feb 14");
    expect(deadlineShort(getPromoState(ct("2027-03-01T12:00:00")))).toBeNull();
  });
});

describe("formatting", () => {
  it("formats whole-dollar prices without cents", () => {
    expect(formatPrice(12900)).toBe("$129");
    expect(formatPrice(5950)).toBe("$59.50");
  });

  it("formats countdowns with days, then seconds inside the last day", () => {
    expect(formatCountdown(3 * 86400_000 + 4 * 3600_000 + 12 * 60_000)).toBe("3d 4h 12m");
    expect(formatCountdown(4 * 3600_000 + 5 * 60_000 + 7_000)).toBe("4h 05m 07s");
    expect(formatCountdown(-5)).toBe("0h 00m 00s");
  });
});
