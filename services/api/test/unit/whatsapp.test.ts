import type { DynamoDBRecord } from "aws-lambda";
import { SocialMessagingClient, SendWhatsAppMessageCommand } from "@aws-sdk/client-socialmessaging";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { createWhatsAppHandler } from "../../src/whatsapp/handler";
import { loadSender, loadTarget, type WhatsAppSender, type WhatsAppTarget } from "../../src/whatsapp/providers";

const sessionId = "10000000-0000-4000-8000-000000000000";
const otherSession = "20000000-0000-4000-8000-000000000000";
const firstPhone = "+12025550101";
const secondPhone = "+12025550102";
const thirdPhone = "+12025550103";
const target: WhatsAppTarget = { sessionIds: [sessionId], phoneNumbers: [firstPhone] };
const now = new Date("2026-12-11T10:00:00.000Z").valueOf();
const expiration = Math.floor(now / 1000 + 3600);
type Image = NonNullable<NonNullable<DynamoDBRecord["dynamodb"]>["NewImage"]>;

function inspection(id = "p01", session = sessionId): Image {
  return {
    pk: { S: `SESSION#${session}` }, sk: { S: `PARCEL#${id}` }, parcelId: { S: id },
    status: { S: "PROGRAMADA" }, createdAt: { S: new Date(now).toISOString() }, expiresAt: { N: String(expiration) },
  };
}

function report(reportedAt = new Date(now).toISOString()): Image {
  return {
    pk: { S: `SESSION#${sessionId}` }, sk: { S: "REPORT#p01" }, parcelId: { S: "p01" },
    reportedAt: { S: reportedAt }, expiresAt: { N: String(expiration) },
    standingWater: { BOOL: true }, recentHeavyRain: { BOOL: false }, drainageLimited: { BOOL: true },
  };
}

function event(seq: string, image: Image, old?: Image): DynamoDBRecord {
  return { eventName: old ? "MODIFY" : "INSERT", dynamodb: { SequenceNumber: seq, NewImage: image, OldImage: old } };
}

function setup(recipients = target) {
  const claims = new Set<string>();
  const sendTemplate = jest.fn<ReturnType<WhatsAppSender>, Parameters<WhatsAppSender>>(
    async () => ({ status: "ACCEPTED", messageId: "msg-1" }),
  );
  const deps: Parameters<typeof createWhatsAppHandler>[0] = {
    loadTarget: jest.fn(async () => recipients),
    loadSender: jest.fn(async () => sendTemplate),
    claimDelivery: jest.fn(async key => {
      if (claims.has(key)) return false;
      claims.add(key);
      return true;
    }),
    saveOutcome: jest.fn(async () => {}),
    releaseDelivery: jest.fn(async key => { claims.delete(key); }),
    now: () => now,
    log: jest.fn(),
  };
  return { deps, sendTemplate, handler: createWhatsAppHandler(deps) };
}

it("only notifies a newly confirmed inspection in the opted-in session, including reuse after expiry", async () => {
  const { deps, sendTemplate, handler } = setup();
  const record = inspection();
  const currentTwo = inspection("p02");
  const oldTwo: Image = {
    ...currentTwo, createdAt: { S: "2026-12-10T09:00:00.000Z" },
    expiresAt: { N: String(Math.floor(now / 1000 - 3600)) },
  };
  await expect(handler({ Records: [
    event("1", { ...record, sk: { S: "REPORT#p01" } }),
    event("2", { ...record, status: { S: "PENDIENTE" } }),
    event("3", inspection("p01", otherSession)),
    event("4", { ...record, expiresAt: { N: "100" } }),
    event("5", record, { ...record }),
    event("6", record, { ...record, createdAt: { S: "2026-12-11T09:00:00.000Z" } }),
    event("7", record),
    event("8", currentTwo, oldTwo),
  ] })).resolves.toEqual({ batchItemFailures: [] });
  expect(deps.loadTarget).toHaveBeenCalledTimes(1);
  expect(deps.loadSender).toHaveBeenCalledTimes(1);
  expect(sendTemplate).toHaveBeenCalledTimes(2);
  expect(sendTemplate).toHaveBeenNthCalledWith(1, firstPhone, "Inspección programada para Parcela 01");
  expect(sendTemplate).toHaveBeenNthCalledWith(2, firstPhone, "Inspección programada para Parcela 02");
  expect(deps.saveOutcome).toHaveBeenCalledWith(expect.stringMatching(/^INSPECTION#[a-f0-9]{64}$/), {
    status: "ACCEPTED", messageId: "msg-1",
  });
});

it("shares the report summary with three recipients and skips repeated records and unlisted sessions", async () => {
  const { deps, sendTemplate, handler } = setup({ sessionIds: [sessionId], phoneNumbers: [firstPhone, secondPhone, thirdPhone] });
  const current = report();
  const previous = report("2026-12-11T09:55:00.000Z");
  await expect(handler({ Records: [
    event("1", { ...current, pk: { S: `SESSION#${otherSession}` } }),
    event("2", { ...current, drainageLimited: { S: "invalid" } }),
    event("3", current, { ...current }),
    event("4", previous, current),
    event("5", current, previous),
    event("5", current, previous),
  ] })).resolves.toEqual({ batchItemFailures: [] });
  const summary = "Reporte de campo de Parcela 01. Prioridad alta. Señales reportadas (agua estancada, drenaje limitado)";
  expect(sendTemplate.mock.calls).toEqual([
    [firstPhone, summary], [secondPhone, summary], [thirdPhone, summary],
  ]);
  const persistedKeys = jest.mocked(deps.saveOutcome).mock.calls.map(([key]) => key);
  expect(new Set(persistedKeys).size).toBe(3);
  expect(persistedKeys.every(key => /^REPORT#[a-f0-9]{64}$/.test(key))).toBe(true);
});

it("sends to the other recipients when one is throttled and retries only that delivery", async () => {
  const { deps, sendTemplate, handler } = setup({ sessionIds: [sessionId], phoneNumbers: [firstPhone, secondPhone, thirdPhone] });
  sendTemplate
    .mockResolvedValueOnce({ status: "UNKNOWN" })
    .mockResolvedValueOnce({ status: "THROTTLED" });
  const batch = { Records: [event("11", report())] };
  await expect(handler(batch)).resolves.toEqual({ batchItemFailures: [{ itemIdentifier: "11" }] });
  await expect(handler(batch)).resolves.toEqual({ batchItemFailures: [] });
  expect(sendTemplate.mock.calls.map(([phone]) => phone)).toEqual([firstPhone, secondPhone, thirdPhone, secondPhone]);
  expect(deps.releaseDelivery).toHaveBeenCalledTimes(1);
});

it("does not resend an ambiguous provider result when the same inspection is replayed", async () => {
  const { deps, sendTemplate, handler } = setup();
  sendTemplate.mockResolvedValueOnce({ status: "UNKNOWN" });
  await handler({ Records: [event("1", inspection())] });
  await handler({ Records: [event("1", inspection())] });
  expect(sendTemplate).toHaveBeenCalledTimes(1);
  expect(deps.releaseDelivery).not.toHaveBeenCalled();
  expect(deps.saveOutcome).toHaveBeenCalledWith(expect.any(String), { status: "UNKNOWN" });
});

it("releases only an explicitly throttled delivery for a bounded stream retry", async () => {
  const { deps, sendTemplate, handler } = setup();
  sendTemplate.mockResolvedValueOnce({ status: "THROTTLED" });
  const batch = { Records: [event("9", inspection()), event("10", inspection("p02"))] };
  await expect(handler(batch)).resolves.toEqual({ batchItemFailures: [{ itemIdentifier: "9" }] });
  expect(sendTemplate).toHaveBeenCalledTimes(1);
  expect(deps.releaseDelivery).toHaveBeenCalledTimes(1);
  await expect(handler(batch)).resolves.toEqual({ batchItemFailures: [] });
  expect(sendTemplate).toHaveBeenCalledTimes(3);
});

it("does not send when the target secret disables notifications", async () => {
  const { deps, handler } = setup();
  jest.mocked(deps.loadTarget).mockResolvedValueOnce(null);
  await expect(handler({ Records: [event("1", inspection())] })).resolves.toEqual({ batchItemFailures: [] });
  expect(deps.claimDelivery).not.toHaveBeenCalled();
  expect(deps.loadSender).not.toHaveBeenCalled();
});

it("retries a sender configuration failure before claiming any recipient", async () => {
  const { deps, sendTemplate, handler } = setup();
  jest.mocked(deps.loadSender).mockRejectedValueOnce(new Error("Credentials unavailable"));
  const batch = { Records: [event("22", report())] };
  await expect(handler(batch)).resolves.toEqual({ batchItemFailures: [{ itemIdentifier: "22" }] });
  expect(deps.claimDelivery).not.toHaveBeenCalled();
  expect(sendTemplate).not.toHaveBeenCalled();
  expect(deps.log).toHaveBeenCalledWith("SENDER_CONFIG_RETRY");
  await expect(handler(batch)).resolves.toEqual({ batchItemFailures: [] });
  expect(sendTemplate).toHaveBeenCalledTimes(1);
});

describe("AWS adapter", () => {
  afterEach(() => jest.restoreAllMocks());

  it("requires explicit consent and reads normalized E.164 from Secrets Manager", async () => {
    const previousEnv = process.env;
    process.env = { ...previousEnv, WHATSAPP_TARGET_SECRET_ARN: "test-only-secret" };
    try {
      jest.spyOn(SecretsManagerClient.prototype, "send")
        .mockResolvedValueOnce({ SecretString: JSON.stringify({ phoneNumber: "+1 (202) 555-0101", enabled: true, sessionId }) } as never)
        .mockResolvedValueOnce({ SecretString: JSON.stringify({ phoneNumber: firstPhone, sessionId }) } as never);
      await expect(loadTarget()).resolves.toEqual(target);
      await expect(loadTarget()).rejects.toThrow("Invalid WhatsApp recipient secret");
    } finally {
      process.env = previousEnv;
    }
  });

  it("normalizes and deduplicates recipients and keeps a pending configuration disabled", async () => {
    const previousEnv = process.env;
    process.env = { ...previousEnv, WHATSAPP_TARGET_SECRET_ARN: "test-only-secret" };
    try {
      jest.spyOn(SecretsManagerClient.prototype, "send")
        .mockResolvedValueOnce({ SecretString: JSON.stringify({
          enabled: true, phoneNumbers: [firstPhone, "+1 (202) 555-0101", secondPhone, thirdPhone],
          sessionIds: [sessionId, sessionId, otherSession],
        }) } as never)
        .mockResolvedValueOnce({ SecretString: JSON.stringify({ enabled: false, phoneNumbers: [firstPhone], sessionIds: [] }) } as never)
        .mockResolvedValueOnce({ SecretString: JSON.stringify({ enabled: true, phoneNumbers: [firstPhone], sessionIds: [] }) } as never);
      await expect(loadTarget()).resolves.toEqual({ phoneNumbers: [firstPhone, secondPhone, thirdPhone], sessionIds: [sessionId, otherSession] });
      await expect(loadTarget()).resolves.toBeNull();
      await expect(loadTarget()).rejects.toThrow("Invalid WhatsApp recipient secret");
    } finally {
      process.env = previousEnv;
    }
  });

  it("sends the approved template with one parcel parameter and reports acceptance separately from delivery", async () => {
    const previousEnv = process.env;
    process.env = {
      ...previousEnv,
      WHATSAPP_ORIGINATION_PHONE_NUMBER_ID: "arn:aws:social-messaging:us-east-2:000000000000:phone-number-id/abc123",
      WHATSAPP_TEMPLATE_NAME: "rastragua_inspeccion",
      WHATSAPP_TEMPLATE_LANGUAGE: "es",
      WHATSAPP_META_API_VERSION: "v22.0",
    };
    delete process.env.WHATSAPP_PROVIDER;
    try {
      const send = jest.spyOn(SocialMessagingClient.prototype, "send").mockResolvedValue({ messageId: "wamid.mock" } as never);
      const sendTemplate = await loadSender();
      await expect(sendTemplate(firstPhone, "Parcela 01")).resolves.toEqual({ status: "ACCEPTED", messageId: "wamid.mock" });
      const [command] = send.mock.calls[0];
      expect(command).toBeInstanceOf(SendWhatsAppMessageCommand);
      const input = (command as SendWhatsAppMessageCommand).input;
      expect(input.originationPhoneNumberId).toBe("phone-number-id-abc123");
      expect(input.metaApiVersion).toBe("v22.0");
      expect(JSON.parse(Buffer.from(input.message!).toString("utf8"))).toEqual({
        messaging_product: "whatsapp", recipient_type: "individual", to: firstPhone, type: "template",
        template: {
          name: "rastragua_inspeccion", language: { code: "es" },
          components: [{ type: "body", parameters: [{ type: "text", text: "Parcela 01" }] }],
        },
      });
    } finally {
      process.env = previousEnv;
    }
  });
});

describe("Meta adapter", () => {
  const credentials = { accessToken: "fixture_meta", phoneNumberId: "12345678901" };
  const credentialSecret = "test-meta-sender-secret";
  let previousEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    previousEnv = process.env;
    process.env = {
      ...previousEnv,
      WHATSAPP_PROVIDER: "meta",
      WHATSAPP_META_CREDENTIALS_SECRET_ARN: credentialSecret,
      WHATSAPP_META_API_VERSION: "v27.0",
      WHATSAPP_TEMPLATE_NAME: "rastragua_actualizacion",
      WHATSAPP_TEMPLATE_LANGUAGE: "es",
    };
  });

  afterEach(() => {
    process.env = previousEnv;
    jest.restoreAllMocks();
  });

  it("posts the template to the fixed Meta endpoint with separately loaded credentials", async () => {
    const loadSecret = jest.spyOn(SecretsManagerClient.prototype, "send")
      .mockResolvedValue({ SecretString: JSON.stringify(credentials) } as never);
    const fetchMessage = jest.spyOn(global, "fetch")
      .mockResolvedValue(Response.json({ messages: [{ id: "wamid.fixture" }] }));
    const awsSend = jest.spyOn(SocialMessagingClient.prototype, "send").mockResolvedValue({} as never);
    const sendTemplate = await loadSender();
    await expect(sendTemplate(firstPhone, "Reporte de campo de Parcela 01")).resolves.toEqual({
      status: "ACCEPTED", messageId: "wamid.fixture",
    });
    expect(loadSecret).toHaveBeenCalledTimes(1);
    expect(loadSecret.mock.calls[0][0]).toHaveProperty("input.SecretId", credentialSecret);
    expect(fetchMessage).toHaveBeenCalledTimes(1);
    expect(awsSend).not.toHaveBeenCalled();
    const [url, request] = fetchMessage.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v27.0/12345678901/messages");
    expect(request).toMatchObject({
      method: "POST", headers: { Authorization: "Bearer fixture_meta", "Content-Type": "application/json" }, redirect: "error",
    });
    expect(JSON.parse(request?.body as string)).toEqual({
      messaging_product: "whatsapp", recipient_type: "individual", to: firstPhone.slice(1), type: "template",
      template: {
        name: "rastragua_actualizacion", language: { code: "es" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Reporte de campo de Parcela 01" }] }],
      },
    });
  });

  it.each([
    [429, {}, "THROTTLED"],
    [400, { error: { code: 131056 } }, "THROTTLED"],
    [403, { error: { code: 190 } }, "REJECTED"],
    [400, { error: { code: 131048 } }, "REJECTED"],
    [500, { error: { code: 131056 } }, "UNKNOWN"],
    [408, {}, "UNKNOWN"],
    [200, { messages: [] }, "UNKNOWN"],
  ])("classifies HTTP %s with %j as %s without falling back to AWS", async (status, body, outcome) => {
    jest.spyOn(SecretsManagerClient.prototype, "send")
      .mockResolvedValue({ SecretString: JSON.stringify(credentials) } as never);
    const fetchMessage = jest.spyOn(global, "fetch").mockResolvedValue(Response.json(body, { status }));
    const awsSend = jest.spyOn(SocialMessagingClient.prototype, "send").mockResolvedValue({} as never);
    const sendTemplate = await loadSender();
    await expect(sendTemplate(firstPhone, "Parcela 01")).resolves.toEqual({ status: outcome });
    expect(fetchMessage).toHaveBeenCalledTimes(1);
    expect(awsSend).not.toHaveBeenCalled();
  });

  it("preserves the claim when Meta transport fails with an ambiguous result", async () => {
    jest.spyOn(SecretsManagerClient.prototype, "send")
      .mockResolvedValue({ SecretString: JSON.stringify(credentials) } as never);
    const fetchMessage = jest.spyOn(global, "fetch").mockRejectedValue(new TypeError("network failure"));
    const awsSend = jest.spyOn(SocialMessagingClient.prototype, "send").mockResolvedValue({} as never);
    const sendTemplate = await loadSender();
    await expect(sendTemplate(firstPhone, "Parcela 01")).resolves.toEqual({ status: "UNKNOWN" });
    expect(fetchMessage).toHaveBeenCalledTimes(1);
    expect(awsSend).not.toHaveBeenCalled();
  });

  it("rejects invalid sender credentials before any request", async () => {
    jest.spyOn(SecretsManagerClient.prototype, "send").mockResolvedValue({
      SecretString: JSON.stringify({ ...credentials, phoneNumberId: "123/456" }),
    } as never);
    const fetchMessage = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({}));
    await expect(loadSender()).rejects.toThrow("Invalid WhatsApp Meta credentials");
    expect(fetchMessage).not.toHaveBeenCalled();
  });

  it("rejects a missing secret, invalid version and unsupported provider before loading credentials", async () => {
    const loadSecret = jest.spyOn(SecretsManagerClient.prototype, "send").mockResolvedValue({} as never);
    delete process.env.WHATSAPP_META_CREDENTIALS_SECRET_ARN;
    await expect(loadSender()).rejects.toThrow("Missing WHATSAPP_META_CREDENTIALS_SECRET_ARN");
    process.env.WHATSAPP_META_API_VERSION = "wrong/version";
    await expect(loadSender()).rejects.toThrow("Invalid WhatsApp Meta API version");
    process.env.WHATSAPP_PROVIDER = "unsupported";
    await expect(loadSender()).rejects.toThrow("Invalid WhatsApp provider");
    expect(loadSecret).not.toHaveBeenCalled();
  });
});
