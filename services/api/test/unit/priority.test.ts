import { calculatePriority } from "../../src/domain/priority";

describe("calculatePriority", () => {
  it("ALTA cuando standingWater=true aunque los demás sean falsos", () => {
    const { priority, reasons } = calculatePriority({
      standingWater: true,
      recentHeavyRain: false,
      drainageLimited: false,
    });
    expect(priority).toBe("ALTA");
    expect(reasons).toEqual(["STANDING_WATER"]);
  });

  it("ALTA cuando recentHeavyRain y drainageLimited son ambos true", () => {
    const { priority, reasons } = calculatePriority({
      standingWater: false,
      recentHeavyRain: true,
      drainageLimited: true,
    });
    expect(priority).toBe("ALTA");
    expect(reasons).toEqual(["RECENT_HEAVY_RAIN", "DRAINAGE_LIMITED"]);
  });

  it("ALTA con las tres observaciones true (p01 del catálogo)", () => {
    const { priority, reasons } = calculatePriority({
      standingWater: true,
      recentHeavyRain: true,
      drainageLimited: true,
    });
    expect(priority).toBe("ALTA");
    expect(reasons).toEqual(["STANDING_WATER", "RECENT_HEAVY_RAIN", "DRAINAGE_LIMITED"]);
  });

  it("MEDIA cuando solo recentHeavyRain=true (p02 del catálogo)", () => {
    const { priority, reasons } = calculatePriority({
      standingWater: false,
      recentHeavyRain: true,
      drainageLimited: false,
    });
    expect(priority).toBe("MEDIA");
    expect(reasons).toEqual(["RECENT_HEAVY_RAIN"]);
  });

  it("MEDIA cuando solo drainageLimited=true", () => {
    const { priority, reasons } = calculatePriority({
      standingWater: false,
      recentHeavyRain: false,
      drainageLimited: true,
    });
    expect(priority).toBe("MEDIA");
    expect(reasons).toEqual(["DRAINAGE_LIMITED"]);
  });

  it("BAJA cuando todas las observaciones son falsas (p03 del catálogo)", () => {
    const { priority, reasons } = calculatePriority({
      standingWater: false,
      recentHeavyRain: false,
      drainageLimited: false,
    });
    expect(priority).toBe("BAJA");
    expect(reasons).toEqual(["NO_SIGNALS"]);
  });

  it("El orden de reasons siempre es STANDING_WATER → RECENT_HEAVY_RAIN → DRAINAGE_LIMITED", () => {
    const { reasons } = calculatePriority({
      standingWater: true,
      recentHeavyRain: false,
      drainageLimited: true,
    });
    expect(reasons).toEqual(["STANDING_WATER", "DRAINAGE_LIMITED"]);
  });
});
