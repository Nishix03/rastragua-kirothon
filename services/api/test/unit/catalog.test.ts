import { SCENARIO, PARCEL_MAP } from "../../src/domain/catalog";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const scenarioFixture = require(
  require("path").resolve(__dirname, "../../../../contracts/scenario.example.json")
) as {
  scenarioId: string;
  name: string;
  simulated: boolean;
  parcels: Array<{
    id: string;
    name: string;
    crop: string;
    observations: { standingWater: boolean; recentHeavyRain: boolean; drainageLimited: boolean };
    priority: string;
    reasons: string[];
  }>;
};

describe("SCENARIO catalog", () => {
  it("publica exactamente el fixture del contrato", () => {
    expect(SCENARIO).toEqual(scenarioFixture);
  });

  it("tiene el mismo scenarioId que el fixture del contrato", () => {
    expect(SCENARIO.scenarioId).toBe(scenarioFixture.scenarioId);
  });

  it("está marcado como simulado", () => {
    expect(SCENARIO.simulated).toBe(true);
  });

  it("contiene exactamente las mismas parcelas que el fixture (por id)", () => {
    const catalogIds = SCENARIO.parcels.map((p) => p.id).sort();
    const fixtureIds = scenarioFixture.parcels.map((p) => p.id).sort();
    expect(catalogIds).toEqual(fixtureIds);
  });

  it("calcula la misma prioridad que el fixture para cada parcela", () => {
    for (const fixtureParcela of scenarioFixture.parcels) {
      const catalogParcela = PARCEL_MAP.get(fixtureParcela.id);
      expect(catalogParcela).toBeDefined();
      expect(catalogParcela!.priority).toBe(fixtureParcela.priority);
    }
  });

  it("calcula los mismos reasons que el fixture para cada parcela", () => {
    for (const fixtureParcela of scenarioFixture.parcels) {
      const catalogParcela = PARCEL_MAP.get(fixtureParcela.id);
      expect(catalogParcela!.reasons).toEqual(fixtureParcela.reasons);
    }
  });

  it("está ordenado: prioridad descendente, luego id ascendente", () => {
    const parcels = SCENARIO.parcels;
    const ranks = { ALTA: 3, MEDIA: 2, BAJA: 1 } as const;
    for (let i = 0; i < parcels.length - 1; i++) {
      const a = parcels[i];
      const b = parcels[i + 1];
      const rankA = ranks[a.priority];
      const rankB = ranks[b.priority];
      if (rankA === rankB) {
        expect(a.id.localeCompare(b.id)).toBeLessThanOrEqual(0);
      } else {
        expect(rankA).toBeGreaterThan(rankB);
      }
    }
  });

  it("cada parcela expone exactamente las claves del contrato", () => {
    for (const p of SCENARIO.parcels) {
      expect(p).toHaveProperty("id");
      expect(p).toHaveProperty("name");
      expect(p).toHaveProperty("crop");
      expect(p).toHaveProperty("observations");
      expect(p).toHaveProperty("priority");
      expect(p).toHaveProperty("reasons");
      expect(typeof p.observations.standingWater).toBe("boolean");
      expect(typeof p.observations.recentHeavyRain).toBe("boolean");
      expect(typeof p.observations.drainageLimited).toBe("boolean");
    }
  });
});
