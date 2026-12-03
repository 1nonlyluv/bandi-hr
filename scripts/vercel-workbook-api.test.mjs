import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import Workbook from "exceljs/lib/doc/workbook.js";
import { createWorkbookApi, uploadMonths } from "./vercel-workbook-api.mjs";

process.env.TZ = "Asia/Seoul";
const viewerOrigin = "https://viewer.example";

async function workbookFor(tabs) {
  const workbook = new Workbook();
  for (const [name, year, month, code, incomplete] of tabs) {
    const sheet = workbook.addWorksheet(name);
    sheet.getCell("B1").value = month === 1 ? "근무편성표 Ver. 3.2" : "근무편성표";
    sheet.getCell("C6").value = "테스트 직원";
    sheet.getCell("E6").value = "사무원";
    sheet.getCell("G5").value = "요일";
    sheet.getCell("G28").value = "오전 회의";
    sheet.getCell("B29").value = "연차/휴무 기준";
    sheet.getCell("G29").value = "원하는 연차";
    sheet.getCell("H29").value = "오전반차 08:10~12:40";
    sheet.getCell("I29").value = "교육";
    const last = new Date(year, month, 0).getDate();
    for (let day = 1; day <= last; day++) {
      sheet.getCell(4, 6 + day).value = day;
      if (!incomplete || day === 1) sheet.getCell(6, 6 + day).value = code;
    }
  }
  return workbook.xlsx.writeBuffer();
}

test("Korean midnight, month-end, leap day and new year boundaries", () => {
  assert.deepEqual(uploadMonths(new Date("2026-11-30T14:59:59Z")), []);
  assert.deepEqual(uploadMonths(new Date("2026-11-30T15:00:00Z")), ["2026-12"]);
  assert.deepEqual(uploadMonths(new Date("2026-12-31T14:59:59Z")), ["2026-12", "2027-01"]);
  assert.deepEqual(uploadMonths(new Date("2026-12-31T15:00:00Z")), ["2027-01"]);
  assert.deepEqual(uploadMonths(new Date("2027-01-24T15:00:00Z")), ["2027-01", "2027-02"]);
  assert.deepEqual(uploadMonths(new Date("2027-12-25T00:00:00Z")), ["2027-12", "2028-01"]);
  assert.deepEqual(uploadMonths(new Date("2028-02-23T00:00:00Z")), ["2028-02", "2028-03"]);
});

test("Vercel handler validates authentication, publication scope and month retrieval", async () => {
  const months = new Map();
  const sessions = new Map();
  let now = new Date("2026-11-30T14:59:59Z");

  // Stand in for the PostgREST endpoint while exercising the full Node handler.
  async function fetchRemote(address, options) {
    const url = new URL(address);
    const body = options.body && JSON.parse(options.body);
    if (url.pathname.endsWith("/bandihr_record_login_attempt")) return Response.json(true);
    if (url.pathname.endsWith("/bandihr_publish_months")) {
      const entries = Object.entries(body.month_payloads);
      if (entries.some(([key]) => months.get(key)?.uploaded_at >= body.received_at)) return Response.json(false);
      for (const [key, payload] of entries) {
        months.set(key, { uploaded_at: body.received_at, revision: body.upload_revision, payload });
      }
      return Response.json(true);
    }
    if (url.pathname.endsWith("/bandihr_admin_sessions")) {
      const token = url.searchParams.get("token_hash")?.slice(3);
      if (options.method === "POST") {
        sessions.set(body.token_hash, { expires_at: body.expires_at });
        return new Response(null, { status: 201 });
      }
      if (options.method === "DELETE") {
        sessions.delete(token);
        return new Response(null, { status: 204 });
      }
      return Response.json(sessions.has(token) ? [sessions.get(token)] : []);
    }
    assert.ok(url.pathname.endsWith("/bandihr_schedule_months"));
    const key = url.searchParams.get("month_key")?.slice(3);
    if (key) return Response.json(months.has(key) ? [months.get(key)] : []);
    return Response.json([...months].map(([month_key, { uploaded_at, revision }]) => ({ month_key, uploaded_at, revision })));
  }

  const server = createServer(createWorkbookApi({
    env: {
      SUPABASE_URL: "https://db.example",
      SUPABASE_SERVICE_ROLE_KEY: "test-key",
      BANDI_HR_ADMIN_PASSWORD: "test-password",
      BANDI_HR_VIEWER_ORIGIN: viewerOrigin,
    },
    clock: () => now,
    fetchRemote,
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = (route, body, token) => fetch(`${base}/${route}`, {
    method: "POST", body, headers: { origin: viewerOrigin, ...(token && { authorization: `Bearer ${token}` }) },
  });
  const login = async () => (await (await post("login", "test-password")).json()).token;
  const publish = async (tabs, expected) => {
    const response = await post("upload", await workbookFor(tabs), await login());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), expected);
  };
  try {
    const preflight = await fetch(`${base}/upload`, { method: "OPTIONS", headers: { origin: viewerOrigin } });
    assert.equal(preflight.headers.get("access-control-allow-origin"), viewerOrigin);
    assert.equal((await post("login", "incorrect")).status, 401);
    assert.equal((await post("upload", "not excel")).status, 401);
    assert.equal((await post("upload", "not excel", await login())).status, 409);
    now = new Date("2026-12-01T00:00:00Z");
    await publish([["26년12월", 2026, 12, "D/▲"], ["1월", 2027, 1, "D"]], { applied: ["2026-12"], skipped: [] });
    const december = await (await fetch(`${base}/month?key=2026-12`)).json();
    assert.equal(december.payload.days[0].workEmployees[0].workWeight, 0.5);
    assert.equal(december.payload.days[0].offEmployees[0].leaveType, "오후연차반차");
    assert.equal(december.payload.days[0].offCount, 0.5);
    assert.equal(december.payload.days[0].remarks, "오전 회의");
    assert.doesNotMatch(december.payload.days[1].remarks, /오전반차/);
    assert.doesNotMatch(december.payload.days[2].remarks, /교육/);
    now = new Date("2027-01-10T00:00:00Z");
    assert.equal((await post("upload", "not excel", await login())).status, 422);
    await publish([["1월", 2027, 1, "D"], ["2월", 2027, 2, "D"]], { applied: ["2027-01"], skipped: [] });
    now = new Date("2027-01-25T01:00:00Z");
    await publish([["27년 1월", 2027, 1, "●"], ["2월", 2027, 2, "D", true]], {
      applied: ["2027-01"], skipped: ["2027-02"],
    });
    now = new Date("2027-01-25T02:00:00Z");
    await publish([["2027년 1월", 2027, 1, "●"], ["02월", 2027, 2, "D"]], {
      applied: ["2027-01", "2027-02"], skipped: [],
    });
    const january = await (await fetch(`${base}/month?key=2027-01`)).json();
    assert.equal(january.payload.days[0].offCount, 1);
    assert.equal(january.payload.month.version, "3.2");
    const february = await (await fetch(`${base}/month?key=2027-02`)).json();
    assert.equal(february.payload.month.version, undefined);
    now = new Date("2027-02-08T00:00:00Z");
    await publish([["1월", 2027, 1, "D"], ["2월", 2027, 2, "▲/D"]], { applied: ["2027-02"], skipped: [] });
    const updatedFebruary = await (await fetch(`${base}/month?key=2027-02`)).json();
    assert.equal(updatedFebruary.payload.days[0].workEmployees[0].workWeight, 0.5);
    assert.equal(updatedFebruary.payload.days[0].offEmployees[0].leaveType, "오전연차반차");
    assert.equal(updatedFebruary.payload.days[0].offCount, 0.5);
    assert.deepEqual(await (await fetch(`${base}/month?key=2027-01`)).json(), january);
    for (const [hour, code, leaveType] of [
      ["01", "●/D", "오전반차"],
      ["02", "D/●", "오후반차"],
    ]) {
      now = new Date(`2027-02-08T${hour}:00:00Z`);
      await publish([["2월", 2027, 2, code]], { applied: ["2027-02"], skipped: [] });
      const { payload } = await (await fetch(`${base}/month?key=2027-02`)).json();
      assert.equal(payload.days[0].workEmployees[0].workWeight, 0.5);
      assert.equal(payload.days[0].offEmployees[0].offWeight, 0.5);
      assert.equal(payload.days[0].offEmployees[0].leaveType, leaveType);
    }
    const index = await (await fetch(`${base}/schedule`)).json();
    assert.deepEqual(index.map((row) => row.month_key), ["2026-12", "2027-01", "2027-02"]);
    assert.ok(index.every((row) => row.revision && !row.payload));
    const token = await login();
    assert.equal((await post("logout", undefined, token)).status, 200);
    assert.equal((await post("upload", "not excel", token)).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
