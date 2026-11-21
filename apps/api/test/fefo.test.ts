import { expect, it } from "vitest";
import { allocateFefo } from "../src/fefo.js";

it("uses earliest positive unexpired stock and splits the request", () => {
  expect(
    allocateFefo(
      [
        {
          batch_id: "late",
          batch_number: "L",
          expiry_date: "2027-07-01",
          available: 20,
        },
        {
          batch_id: "empty",
          batch_number: "E",
          expiry_date: "2027-01-01",
          available: 0,
        },
        {
          batch_id: "expired",
          batch_number: "X",
          expiry_date: "2026-12-31",
          available: 40,
        },
        {
          batch_id: "early",
          batch_number: "M",
          expiry_date: "2027-03-01",
          available: 20,
        },
      ],
      30,
      "2027-01-01",
    ),
  ).toMatchObject({
    available: 40,
    allocations: [
      { batch_id: "early", take: 20 },
      { batch_id: "late", take: 10 },
    ],
  });
});
