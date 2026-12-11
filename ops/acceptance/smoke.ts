/**
 * Smoke tests de integración · Rastragua API
 *
 * Ejecutar contra la URL del entorno de prueba:
 *   API_BASE_URL=https://<id>.execute-api.<region>.amazonaws.com \
 *   npx ts-node ops/acceptance/smoke.ts
 *
 * No escribe datos reales de producción. Usa UUID v4 aleatorio por ejecución.
 * Cada test imprime OK o FAIL con el detalle del fallo.
 */

import * as crypto from "crypto";

const BASE = process.env["API_BASE_URL"];
if (!BASE) {
  console.error("Falta API_BASE_URL");
  process.exit(1);
}

const SESSION = crypto.randomUUID();
const KNOWN_PARCEL = "p01";
const UNKNOWN_PARCEL = "zz00";
const INVALID_SESSION = "not-a-uuid";

let passed = 0;
let failed = 0;

async function check(
  name: string,
  fn: () => Promise<void>
): Promise<void> {
  try {
    await fn();
    console.log(`  OK  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${(err as Error).message}`);
    failed++;
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

async function get(path: string): Promise<{ status: number; body: unknown; requestId: string | null }> {
  const res = await fetch(`${BASE}${path}`);
  const body = await res.json().catch(() => null);
  return { status: res.status, body, requestId: res.headers.get("x-request-id") };
}

async function put(path: string): Promise<{ status: number; body: unknown; requestId: string | null }> {
  const res = await fetch(`${BASE}${path}`, { method: "PUT" });
  const body = await res.json().catch(() => null);
  return { status: res.status, body, requestId: res.headers.get("x-request-id") };
}

// ─── Suite ────────────────────────────────────────────────────────────────────

console.log(`\nSmoke tests → ${BASE}`);
console.log(`Sesión de prueba: ${SESSION}\n`);

await check("GET /health devuelve 200 y {status:ok}", async () => {
  const r = await get("/health");
  assert(r.status === 200, `status ${r.status}`);
  assert((r.body as { status: string }).status === "ok", "body.status !== ok");
});

await check("GET /health incluye X-Request-Id", async () => {
  const r = await get("/health");
  assert(r.requestId !== null, "X-Request-Id ausente");
});

await check("GET /v1/scenario devuelve 200 con parcelas ordenadas", async () => {
  const r = await get("/v1/scenario");
  assert(r.status === 200, `status ${r.status}`);
  const body = r.body as { parcels: Array<{ priority: string }> };
  assert(Array.isArray(body.parcels), "parcels no es array");
  assert(body.parcels[0].priority === "ALTA", `primera parcela priority=${body.parcels[0].priority}`);
});

await check("GET /v1/scenario — cada parcela tiene reasons con al menos un elemento", async () => {
  const r = await get("/v1/scenario");
  const body = r.body as { parcels: Array<{ reasons: unknown[] }> };
  for (const p of body.parcels) {
    assert(p.reasons.length > 0, `parcela sin reasons`);
  }
});

await check("GET inspecciones sesión nueva → cola vacía", async () => {
  const r = await get(`/v1/sessions/${SESSION}/inspections`);
  assert(r.status === 200, `status ${r.status}`);
  assert(
    JSON.stringify((r.body as { inspections: unknown[] }).inspections) === "[]",
    "inspections no vacío"
  );
});

await check("PUT inspección — primer alta devuelve 201", async () => {
  const r = await put(`/v1/sessions/${SESSION}/inspections/${KNOWN_PARCEL}`);
  assert(r.status === 201, `status ${r.status}, body: ${JSON.stringify(r.body)}`);
  const body = r.body as { parcelId: string; status: string; createdAt: string };
  assert(body.parcelId === KNOWN_PARCEL, `parcelId=${body.parcelId}`);
  assert(body.status === "PROGRAMADA", `status=${body.status}`);
  assert(typeof body.createdAt === "string", "createdAt ausente");
});

await check("PUT inspección — reintento devuelve 200 con mismo createdAt", async () => {
  const first = await put(`/v1/sessions/${SESSION}/inspections/${KNOWN_PARCEL}`);
  const second = await put(`/v1/sessions/${SESSION}/inspections/${KNOWN_PARCEL}`);
  assert(second.status === 200, `status reintento ${second.status}`);
  const b1 = first.body as { createdAt: string };
  const b2 = second.body as { createdAt: string };
  assert(b1.createdAt === b2.createdAt, `createdAt cambió: ${b1.createdAt} → ${b2.createdAt}`);
});

await check("GET inspecciones tras alta → una sola fila", async () => {
  const r = await get(`/v1/sessions/${SESSION}/inspections`);
  const body = r.body as { inspections: unknown[] };
  assert(body.inspections.length === 1, `filas: ${body.inspections.length}`);
});

await check("Aislamiento: segunda sesión tiene cola vacía", async () => {
  const session2 = crypto.randomUUID();
  const r = await get(`/v1/sessions/${session2}/inspections`);
  const body = r.body as { inspections: unknown[] };
  assert(body.inspections.length === 0, `sesión2 tiene ${body.inspections.length} filas`);
});

await check("PUT sesión inválida → 400 INVALID_SESSION", async () => {
  const r = await put(`/v1/sessions/${INVALID_SESSION}/inspections/${KNOWN_PARCEL}`);
  assert(r.status === 400, `status ${r.status}`);
  assert((r.body as { code: string }).code === "INVALID_SESSION", `code=${(r.body as { code: string }).code}`);
});

await check("PUT parcela desconocida → 404 PARCEL_NOT_FOUND", async () => {
  const r = await put(`/v1/sessions/${SESSION}/inspections/${UNKNOWN_PARCEL}`);
  assert(r.status === 404, `status ${r.status}`);
  assert((r.body as { code: string }).code === "PARCEL_NOT_FOUND", `code=${(r.body as { code: string }).code}`);
});

await check("GET sesión inválida → 400 INVALID_SESSION", async () => {
  const r = await get(`/v1/sessions/${INVALID_SESSION}/inspections`);
  assert(r.status === 400, `status ${r.status}`);
  assert((r.body as { code: string }).code === "INVALID_SESSION", `code=${(r.body as { code: string }).code}`);
});

await check("X-Request-Id presente en respuesta de error", async () => {
  const r = await put(`/v1/sessions/${INVALID_SESSION}/inspections/${KNOWN_PARCEL}`);
  assert(r.requestId !== null, "X-Request-Id ausente en error 400");
});

// ─── Resumen ──────────────────────────────────────────────────────────────────

console.log(`\n${passed + failed} pruebas — ${passed} OK, ${failed} FAIL\n`);
if (failed > 0) process.exit(1);
