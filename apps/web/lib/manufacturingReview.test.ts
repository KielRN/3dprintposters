import { describe, expect, it } from "vitest";
import {
  colorAction,
  correctionFileError,
  type ManufacturingReview,
} from "./manufacturingReview";

describe("manufacturing corrections", () => {
  it("only accepts supported corrected file roles and formats", () => {
    expect(correctionFileError("provider-glb", "body.GLB", 100)).toBeNull();
    expect(
      correctionFileError("supplier-painted-3mf", "painted.3mf", 100),
    ).toBeNull();
    expect(correctionFileError("provider-glb", "body.stl", 100)).toBeTruthy();
    expect(correctionFileError("supplier-glb", "body.glb", 100)).toBeTruthy();
    expect(
      correctionFileError("provider-glb", "body.glb", 100 * 1024 * 1024 + 1),
    ).toBeTruthy();
    expect(correctionFileError("provider-glb", "body.glb", 0)).toBeTruthy();
  });
});

describe("paid color conversion", () => {
  const review = (colorStatus: string | null) =>
    ({ colorStatus }) as ManufacturingReview;
  it("checks an existing task and blocks unsafe paid resubmission", () => {
    expect(colorAction(review(null))).toBe("start");
    expect(colorAction(review("pending"))).toBe("check");
    expect(colorAction(review("ready"))).toBe("ready");
    expect(colorAction(review("submission_unknown"))).toBe("blocked");
    expect(colorAction(review("failed"))).toBe("blocked");
  });
});
