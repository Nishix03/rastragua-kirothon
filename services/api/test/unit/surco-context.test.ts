import { BedrockAgentCoreClient } from "@aws-sdk/client-bedrock-agentcore";
import { conversation, weather } from "../../src/surco/context";

const memory = process.env.SURCO_MEMORY_ID;
afterEach(() => {
  jest.restoreAllMocks();
  if (memory) process.env.SURCO_MEMORY_ID = memory;
  else delete process.env.SURCO_MEMORY_ID;
});

test("separa dos sesiones y reconstruye los eventos en orden", async () => {
  process.env.SURCO_MEMORY_ID = "demo";
  const send = jest.spyOn(BedrockAgentCoreClient.prototype, "send").mockImplementation(async () => ({
    events: [2,1].map(n => ({ eventTimestamp: new Date(n), payload: [
      { conversational: { role: "USER", content: { text: "turno " + n } } },
    ] })),
  }));
  expect(await conversation("a").save("Hola", "Bienvenido")).toBe(true);
  expect(await conversation("b").recall()).toEqual([
    { role: "user", text: "turno 1" }, { role: "user", text: "turno 2" },
  ]);
  expect(send.mock.calls[0][0].input).toMatchObject({ actorId: "surco-a", sessionId: "a" });
  expect(send.mock.calls[1][0].input).toMatchObject({ actorId: "surco-b", sessionId: "b" });
});

test("omite consultas sin clima y rechaza los datos antiguos", async () => {
  const query = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ current: { time: "2020-03-01T00:00" } }));
  expect(await weather("¿Qué parcela reviso?", [])).toBeUndefined();
  expect(query).not.toHaveBeenCalled();
  expect(await weather("¿Qué clima hay?", [])).toMatchObject({ unavailable: true });
});

test("obtiene un pronóstico y reutiliza el resultado sin enviar el chat", async () => {
  const time = new Date(Date.now() - 5 * 3600000).toISOString().slice(0,16);
  const values = [1,2,3];
  const query = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({
    current: { time, temperature_2m: 22, relative_humidity_2m: 80, wind_speed_10m: 4, precipitation: 0 },
    daily: { time: Array(3).fill(time.slice(0,10)), precipitation_probability_max: values, precipitation_sum: values, temperature_2m_min: values, temperature_2m_max: values },
  }));
  expect(await weather("temperatura privada", [])).toMatchObject({ current: { temperature_2m: 22 } });
  await weather("¿y mañana?", [{ role: "user", text: "temperatura" }]);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).not.toContain("privada");
});
