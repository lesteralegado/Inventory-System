import { expect, it } from "vitest";
import { needsApproval } from "../src/approval-threshold.js";

it("uses the larger configured threshold and allows equality", () => {
  expect(needsApproval(-10, 100n, 10, 10)).toBe(false);
  expect(needsApproval(11, 100n, 10, 10)).toBe(true);
  expect(needsApproval(-20, 200n, 10, 10)).toBe(false);
  expect(needsApproval(-21, 200n, 10, 10)).toBe(true);
  expect(needsApproval(11, 109n, 10, 10)).toBe(true);
});
