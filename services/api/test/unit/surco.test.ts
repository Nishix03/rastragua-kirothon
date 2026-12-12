import { buildSessionScenario } from "../../src/domain/catalog";
import { createSurcoHandler, type SurcoEvent } from "../../src/surco/handler";
import { synthesize, transcribe } from "../../src/surco/providers";

const sessionId = "3f71b791-8dcb-4faf-bbf0-bfd675f2cf35";
const voiceKey = "fake-test-key";
const answer = "La Parcela 01 tiene prioridad alta.";
const now = Date.parse("2026-12-11T15:00:00Z");

function request(route: string, body: unknown, subject?: string): SurcoEvent {
  return {
    routeKey: `POST /v1/surco/${route}`,
    body: JSON.stringify(body),
    requestContext: {
      requestId: "surco-test",
      authorizer: subject ? { jwt: { claims: { iss: "pilot", sub: subject }, scopes: null } } : undefined,
    },
  };
}

function setup() {
  const context = {
    scenario: buildSessionScenario([]),
    inspections: [{ parcelId: "p01", status: "PROGRAMADA" as const, createdAt: "2026-12-11T14:00:00Z" }],
  };
  const deps = {
    readContext: jest.fn().mockResolvedValue(context),
    invokeRuntime: jest.fn().mockResolvedValue(answer),
    getVoiceKey: jest.fn().mockResolvedValue(voiceKey),
    transcribe: jest.fn().mockResolvedValue("¿Cuál es la prioridad?"),
    synthesize: jest.fn().mockResolvedValue(Buffer.from("ID3")),
    hasSpeechVoice: jest.fn().mockReturnValue(true),
    now: jest.fn().mockReturnValue(now),
  };
  return { context, deps, handle: createSurcoHandler(deps) };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("API de Surco", () => {
  test("rechaza llamadas sin autorizar antes de invocar servicios", async () => {
    const { deps, handle } = setup();
    const result = await handle(request("chat", { message: "Hola" }));
    expect(result.statusCode).toBe(401);
    expect(deps.invokeRuntime).not.toHaveBeenCalled();
    expect(deps.getVoiceKey).not.toHaveBeenCalled();
  });

  test("ignora el contexto recibido y mantiene un identificador de conversación estable por usuario", async () => {
    const { deps, handle } = setup();
    const chat = request("chat", { message: " Hola ", context: { principal: "otro" } }, "staff-1");
    expect((await handle(chat)).statusCode).toBe(200);
    await handle(chat);
    await handle(request("chat", { message: "Hola" }, "staff-2"));

    const [id, message, context] = deps.invokeRuntime.mock.calls[0];
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(message).toBe("Hola");
    expect(context).toEqual({ scenario: buildSessionScenario([]), inspections: [] });
    expect(deps.invokeRuntime.mock.calls[1][0]).toBe(id);
    expect(deps.invokeRuntime.mock.calls[2][0]).not.toBe(id);
    expect(deps.readContext).not.toHaveBeenCalled();
  });

  test("solo consulta la sesión privada para IAM o un JWT con la sesión autorizada", async () => {
    const { context, deps, handle } = setup();
    const chat = request("chat", { message: "¿Qué inspecciones hay?", sessionId }, "staff-1");
    expect((await handle(chat)).statusCode).toBe(403);
    expect(deps.readContext).not.toHaveBeenCalled();

    chat.requestContext.authorizer!.jwt!.claims["custom:surco_session_id"] = sessionId;
    expect((await handle(chat)).statusCode).toBe(200);
    expect(deps.readContext).toHaveBeenCalledWith(sessionId);
    expect(deps.invokeRuntime).toHaveBeenLastCalledWith(expect.any(String), "¿Qué inspecciones hay?", context, []);

    chat.requestContext.authorizer = { iam: {
      accountId: "111111111111", accessKey: "", callerId: "", cognitoIdentity: null, principalOrgId: "",
      userArn: "arn:aws:sts::111111111111:assumed-role/pilot/test", userId: "",
    } };
    expect((await handle(chat)).statusCode).toBe(200);
    expect(deps.readContext).toHaveBeenCalledTimes(2);
  });

  test("devuelve el texto cuando el secreto de voz falla", async () => {
    const { deps, handle } = setup();
    deps.getVoiceKey.mockRejectedValueOnce(new Error("No hay secreto"));
    const result = await handle(request("chat", { message: "Hola" }, "staff-1"));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual({ text: answer });
  });

  test("protege la generación de MP3 de cambios en texto, principal y vigencia del token", async () => {
    const { deps, handle } = setup();
    const chat = await handle(request("chat", { message: "Hola" }, "staff-1"));
    const { text, speechToken } = JSON.parse(chat.body!);
    expect(text).toBe(answer);
    expect((await handle(request("speech", { text: "Distinto", speechToken }, "staff-1"))).statusCode).toBe(403);
    expect((await handle(request("speech", { text, speechToken }, "staff-2"))).statusCode).toBe(403);

    const audio = await handle(request("speech", { text, speechToken }, "staff-1"));
    expect(audio.statusCode).toBe(200);
    expect(audio.headers?.["Content-Type"]).toBe("audio/mpeg");
    expect(audio.isBase64Encoded).toBe(true);
    expect(Buffer.from(audio.body!, "base64")).toEqual(Buffer.from("ID3"));

    deps.now.mockReturnValue(now + 5 * 60 * 1000);
    expect((await handle(request("speech", { text, speechToken }, "staff-1"))).statusCode).toBe(403);
    expect(deps.synthesize).toHaveBeenCalledTimes(1);
  });

  test("valida el tipo y tamaño del audio antes de llamar al proveedor", async () => {
    const { deps, handle } = setup();
    const audioBase64 = Buffer.from("clip").toString("base64");
    const send = (mimeType: string, audio: string) => handle(request("transcribe", { mimeType, audioBase64: audio }, "staff-1"));
    expect((await send("text/plain", audioBase64)).statusCode).toBe(415);
    expect((await send("audio/webm", "Y!==")).statusCode).toBe(400);
    expect((await send("audio/webm", Buffer.alloc(1_000_001).toString("base64"))).statusCode).toBe(413);
    expect(deps.getVoiceKey).not.toHaveBeenCalled();

    expect((await send("audio/webm;codecs=opus", audioBase64)).statusCode).toBe(200);
    expect(deps.transcribe).toHaveBeenCalledWith(voiceKey, Buffer.from("clip"), "audio/webm", "webm");
  });
});

describe("adaptador ElevenLabs", () => {
  test("envía solo el archivo, idioma y configuración de Scribe al endpoint de transcripción", async () => {
    const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ text: "Hola" })));
    await expect(transcribe(voiceKey, Buffer.from("clip"), "audio/webm", "webm")).resolves.toBe("Hola");
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(options?.headers).toEqual({ "xi-api-key": voiceKey });
    expect(options?.redirect).toBe("error");
    const body = options?.body as FormData;
    expect(body.get("model_id")).toBe("scribe_v2");
    expect(body.get("language_code")).toBe("spa");
    expect((body.get("file") as File).name).toBe("surco.webm");
  });

  test("pide MP3 en español con la voz del servidor", async () => {
    const previousVoice = process.env.ELEVENLABS_VOICE_ID;
    process.env.ELEVENLABS_VOICE_ID = "test-voice-id";
    try {
      const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ID3", {
        headers: { "content-type": "audio/mpeg" },
      }));
      await expect(synthesize(voiceKey, answer)).resolves.toEqual(Buffer.from("ID3"));
      const [url, options] = fetcher.mock.calls[0];
      expect(url).toBe("https://api.elevenlabs.io/v1/text-to-speech/test-voice-id?output_format=mp3_22050_32");
      expect(JSON.parse(options?.body as string)).toEqual({ text: answer, model_id: "eleven_flash_v2_5", language_code: "es", voice_settings: { stability: 0.43, similarity_boost: 0.78, speed: 1.02 } });
    } finally {
      if (previousVoice === undefined) delete process.env.ELEVENLABS_VOICE_ID;
      else process.env.ELEVENLABS_VOICE_ID = previousVoice;
    }
  });
});
