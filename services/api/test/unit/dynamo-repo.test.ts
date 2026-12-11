import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { DynamoRepo } from "../../src/infra/DynamoRepo";

const mockSend = jest.fn<Promise<unknown>, [GetCommand | PutCommand | QueryCommand]>();

jest.mock("@aws-sdk/lib-dynamodb", () => ({
  ...jest.requireActual("@aws-sdk/lib-dynamodb"),
  DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
}));

const sessionId = "550e8400-e29b-4d26-a716-446655440000";
const now = new Date("2026-12-11T15:00:00Z");
const seconds = now.getTime() / 1000;
const createdAt = "2026-12-11T14:00:00.000Z";
const stored = { parcelId: "p01", status: "PROGRAMADA", createdAt, expiresAt: seconds + 60 };
const conditional = new ConditionalCheckFailedException({ message: "Conditional write failed", $metadata: {} });

beforeEach(() => {
  mockSend.mockReset();
  jest.spyOn(Date, "now").mockReturnValue(now.getTime());
});
afterEach(() => jest.restoreAllMocks());

it("usa una escritura condicional y conserva la inspección que ganó la carrera", async () => {
  mockSend.mockRejectedValueOnce(conditional).mockResolvedValueOnce({ Item: stored });
  expect(await new DynamoRepo("test-table").upsert(sessionId, "p01")).toEqual({
    created: false,
    inspection: { parcelId: "p01", status: "PROGRAMADA", createdAt },
  });
  const [put, get] = mockSend.mock.calls.map(([command]) => command);
  expect(put).toBeInstanceOf(PutCommand);
  expect(put.input).toMatchObject({
    Item: { pk: "SESSION#" + sessionId, sk: "PARCEL#p01", expiresAt: seconds + 86400 },
    ConditionExpression: "attribute_not_exists(pk) OR expiresAt <= :now",
  });
  expect(get).toBeInstanceOf(GetCommand);
  expect(get.input).toMatchObject({ ConsistentRead: true });
});

it("reintenta la escritura si el ganador venció antes de la lectura", async () => {
  mockSend.mockRejectedValueOnce(conditional)
    .mockResolvedValueOnce({ Item: { ...stored, expiresAt: seconds } })
    .mockResolvedValueOnce({});
  expect(await new DynamoRepo("test-table").upsert(sessionId, "p01")).toEqual({
    created: true,
    inspection: { parcelId: "p01", status: "PROGRAMADA", createdAt: now.toISOString() },
  });
  expect(mockSend.mock.calls[2][0]).toBeInstanceOf(PutCommand);
});

it("limita los reintentos si las escrituras chocan y el registro desaparece", async () => {
  mockSend.mockImplementation(async (command) => {
    if (command instanceof PutCommand) throw conditional;
    return {};
  });
  await expect(new DynamoRepo("test-table").upsert(sessionId, "p01")).rejects.toThrow("escritura concurrente");
  expect(mockSend).toHaveBeenCalledTimes(6);
});

it("pagina una lectura consistente por sesión y filtra los vencidos", async () => {
  const cursor = { pk: "SESSION#" + sessionId, sk: "PARCEL#p00" };
  mockSend.mockResolvedValueOnce({
    Items: [{ ...stored, parcelId: "p00", expiresAt: seconds }], LastEvaluatedKey: cursor,
  }).mockResolvedValueOnce({ Items: [stored] });
  expect(await new DynamoRepo("test-table").listBySession(sessionId)).toEqual([
    { parcelId: "p01", status: "PROGRAMADA", createdAt },
  ]);
  const [firstPage, secondPage] = mockSend.mock.calls.map(([command]) => command);
  expect(firstPage).toBeInstanceOf(QueryCommand);
  expect(firstPage.input).toMatchObject({
    ConsistentRead: true,
    ExpressionAttributeValues: { ":pk": "SESSION#" + sessionId },
  });
  expect(secondPage.input).toMatchObject({ ExclusiveStartKey: cursor });
});
