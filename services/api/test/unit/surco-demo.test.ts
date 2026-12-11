import { DynamoDBClient, TransactWriteItemsCommand, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { createDemoQuota, DemoQuotaExceeded } from "../../src/surco/demo-quota";
import { createSurcoHandler, type SurcoEvent } from "../../src/surco/handler";

const origin = "https://rastragua.example";
const client = "8a504529-04b5-4121-9c54-6effd3d062f3";
const otherClient = "39841661-ec6a-49e8-884c-912999499549";
const ip = "192.0.2.1";
const now = Date.parse("2026-12-11T23:58:00Z");

function request(route: string, body: unknown): SurcoEvent {
  return {
    routeKey: `POST /v1/surco/demo/${route}`,
    body: JSON.stringify(body),
    headers: { Origin: origin, "X-Surco-Client": client },
    requestContext: { requestId: "demo-test", http: { sourceIp: ip } },
  };
}

function setup() {
  const deps = {
    readContext: jest.fn(),
    invokeRuntime: jest.fn().mockResolvedValue("La Parcela 01 tiene prioridad alta."),
    getVoiceKey: jest.fn().mockResolvedValue("fake-test-key"),
    transcribe: jest.fn().mockResolvedValue("Hola, Surco."),
    synthesize: jest.fn().mockResolvedValue(Buffer.from("ID3")),
    hasSpeechVoice: () => true,
    now: () => now,
    demo: { allowedOrigins: [origin], consumeQuota: jest.fn().mockResolvedValue(undefined) },
  };
  return { deps, handle: createSurcoHandler(deps) };
}

function wav(samples: number): Buffer {
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF");
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16_000, 24);
  buffer.writeUInt32LE(32_000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  return buffer;
}

test("requiere origen permitido y origen de red de AWS, y excluye sesiones privadas", async () => {
  const { deps, handle } = setup();
  const chat = request("chat", { message: "Hola" });
  expect((await createSurcoHandler({ ...deps, demo: undefined })(chat)).statusCode).toBe(503);
  expect((await handle({ ...chat, headers: { ...chat.headers, Origin: `${origin}.invalid` } })).statusCode).toBe(403);
  expect((await handle({ ...chat, headers: { ...chat.headers, "X-Surco-Client": "invalid" } })).statusCode).toBe(400);
  expect((await handle({
    ...chat, headers: { ...chat.headers, "X-Forwarded-For": ip }, requestContext: { requestId: "forged-ip" },
  })).statusCode).toBe(400);
  expect((await handle(request("chat", { message: "Hola", sessionId: client }))).statusCode).toBe(403);
  expect((await handle(request("speech", { sessionId: client }))).statusCode).toBe(403);
  expect(deps.demo.consumeQuota).not.toHaveBeenCalled();
  expect(deps.invokeRuntime).not.toHaveBeenCalled();
  expect(deps.getVoiceKey).not.toHaveBeenCalled();

  expect((await handle(chat)).statusCode).toBe(200);
  expect(deps.invokeRuntime).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f]{64}$/), "Hola", expect.objectContaining({ inspections: [] }));
  expect(deps.readContext).not.toHaveBeenCalled();
  expect(deps.demo.consumeQuota).toHaveBeenCalledWith("chat", ip, now);
});

test("responde 429 con la espera hasta medianoche y falla de forma cerrada si DynamoDB no responde", async () => {
  const { deps, handle } = setup();
  deps.demo.consumeQuota.mockRejectedValueOnce(new DemoQuotaExceeded(120)).mockRejectedValueOnce(new Error("network"));
  const exhausted = await handle(request("chat", { message: "Hola" }));
  expect(exhausted.statusCode).toBe(429);
  expect(exhausted.headers?.["Retry-After"]).toBe("120");
  expect(JSON.parse(exhausted.body!).code).toBe("DEMO_QUOTA_EXCEEDED");
  expect((await handle(request("chat", { message: "Hola" }))).statusCode).toBe(503);
  expect(deps.getVoiceKey).not.toHaveBeenCalled();
  expect(deps.invokeRuntime).not.toHaveBeenCalled();
});

test("valida el WAV real de hasta quince segundos antes de consultar la cuota", async () => {
  const { deps, handle } = setup();
  const send = (audio: Buffer, mimeType = "audio/wav") =>
    handle(request("transcribe", { audioBase64: audio.toString("base64"), mimeType }));
  expect((await send(wav(1600), "audio/webm")).statusCode).toBe(415);
  const malformed = wav(1600);
  malformed.writeUInt32LE(48_000, 24);
  expect((await send(malformed)).statusCode).toBe(415);
  expect((await send(wav(240_001))).statusCode).toBe(413);
  expect(deps.demo.consumeQuota).not.toHaveBeenCalled();
  expect(deps.transcribe).not.toHaveBeenCalled();

  const valid = wav(240_000);
  const result = await send(valid);
  expect(result.statusCode).toBe(200);
  expect(JSON.parse(result.body!)).toEqual({ text: "Hola, Surco." });
  expect(deps.demo.consumeQuota).toHaveBeenCalledWith("transcribe", ip, now);
  expect(deps.transcribe).toHaveBeenCalledWith("fake-test-key", valid, "audio/wav", "wav");
});

test("liga la respuesta hablada al navegador y a su IP de origen", async () => {
  const { deps, handle } = setup();
  const chat = await handle(request("chat", { message: "Hola" }));
  const speech = request("speech", JSON.parse(chat.body!));
  expect((await handle({ ...speech, headers: { ...speech.headers, "X-Surco-Client": otherClient } })).statusCode).toBe(403);
  expect((await handle({ ...speech, requestContext: { ...speech.requestContext, http: { sourceIp: "192.0.2.2" } } })).statusCode).toBe(403);
  expect(deps.demo.consumeQuota).toHaveBeenCalledTimes(1);
  expect(deps.synthesize).not.toHaveBeenCalled();

  const result = await handle(speech);
  expect(result).toMatchObject({ statusCode: 200, isBase64Encoded: true, headers: { "Content-Type": "audio/mpeg" } });
  expect(deps.demo.consumeQuota).toHaveBeenLastCalledWith("speech", ip, now);
});

test("actualiza las cuotas de cliente y global juntas y convierte la condición fallida en el límite diario", async () => {
  const send = jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new TransactionCanceledException({
    $metadata: {}, message: "Demo budget exhausted", CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }],
  }));
  const consume = createDemoQuota("DemoQuota", { send } as unknown as DynamoDBClient);
  await consume("speech", ip, now);
  const command: TransactWriteItemsCommand = send.mock.calls[0][0];
  const updates = command.input.TransactItems?.map(item => item.Update);
  expect(updates).toMatchObject([
    { Key: { pk: { S: "DEMO#2026-12-11#speech#GLOBAL" } }, ExpressionAttributeValues: { ":limit": { N: "100" } } },
    { Key: { pk: { S: expect.stringMatching(/^DEMO#2026-12-11#speech#IP#[0-9a-f]{64}$/) } }, ExpressionAttributeValues: { ":limit": { N: "18" } } },
  ]);
  expect(updates?.every(item => item?.ConditionExpression === "attribute_not_exists(#count) OR #count < :limit")).toBe(true);
  await expect(consume("speech", ip, now)).rejects.toMatchObject({ retryAfterSeconds: 120 });
});
