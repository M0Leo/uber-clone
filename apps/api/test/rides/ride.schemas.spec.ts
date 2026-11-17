import { rateRideSchema } from "../../src/rides/dto/ride.schemas";

describe("rateRideSchema", () => {
  it.each([1, 2, 3, 4, 5])("accepts a rating of %i", (rating) => {
    expect(rateRideSchema.parse({ rating })).toEqual({ rating });
  });

  it.each([0, 6, 2.5])("rejects an invalid rating of %s", (rating) => {
    expect(() => rateRideSchema.parse({ rating })).toThrow();
  });

  it("trims feedback and enforces the 1000-character limit", () => {
    expect(
      rateRideSchema.parse({ rating: 5, feedback: "  Great trip  " }),
    ).toEqual({ rating: 5, feedback: "Great trip" });
    expect(() =>
      rateRideSchema.parse({ rating: 5, feedback: "x".repeat(1_001) }),
    ).toThrow();
  });
});
