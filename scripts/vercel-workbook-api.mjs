import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import Workbook from "exceljs/lib/doc/workbook.js";
import { parseScheduleWorkbook } from "./build-schedule-data.mjs";

const maxWorkbookBytes = 4 * 1024 * 1024;
const sessionDuration = 30 * 60 * 1000;
const kstDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const monthPattern = /^20\d{2}-(0[1-9]|1[0-2])$/;
const hash = (value) => createHash("sha256").update(value).digest("hex");

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function monthLength(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function uploadMonths(now) {
  const [year, month, day] = kstDate.format(now).split("-").map(Number);
  if (year < 2026 || (year === 2026 && month < 12)) return [];
  const indexes = day > monthLength(year, month) - 7 ? [month - 1, month] : [month - 1];
  return indexes.map((index) => new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 7));
}

export async function parseUpload(contents, eligible) {
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(contents);
  } catch {
    throw new RequestError(422, "읽을 수 있는 .xlsx 파일을 선택해 주세요.");
  }
  let data;
  try {
    data = await parseScheduleWorkbook(workbook, eligible);
  } catch (error) {
    throw new RequestError(422, error.message);
  }

  const published = {};
  for (const month of data.months) {
    const days = data.days.filter((day) => day.date.startsWith(month.key));
    const [year, number] = month.key.split("-").map(Number);
    if (new Set(month.dates).size !== monthLength(year, number) || days.length !== monthLength(year, number)) continue;
    if (!days.every((day) => day.isSundayClosed || day.allEmployees.some((row) =>
      row.workWeight || row.offWeight || row.trainingWeight))) continue;
    published[month.key] = { month, days };
  }
  if (!published[eligible[0]]) {
    throw new RequestError(422, `${eligible[0]} 탭의 이름 또는 날짜와 근무표 입력을 확인해 주세요.`);
  }
  return published;
}

async function readBody(request, maxBytes) {
  if (Number(request.headers["content-length"]) > maxBytes) {
    throw new RequestError(413, "파일 또는 요청 크기가 너무 큽니다.");
  }
  const chunks = [];
  let size = 0;
  for await (const value of request.iterator({ destroyOnReturn: false })) {
    const chunk = Buffer.from(value);
    size += chunk.length;
    if (size > maxBytes) throw new RequestError(413, "파일 또는 요청 크기가 너무 큽니다.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createWorkbookApi({
  env = process.env, clock = () => new Date(), fetchRemote = fetch,
} = {}) {
  async function db(route, method = "GET", body) {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!env.SUPABASE_URL || !key) throw new RequestError(503, "근무표 저장소 설정을 확인해 주세요.");
    const response = await fetchRemote(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${route}`, {
      method,
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...(!route.startsWith("rpc/") && { prefer: "return=minimal" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Supabase ${route.split("?")[0]} returned ${response.status}`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  return async (request, response) => {
    const origin = request.headers.origin;
    response.setHeader("Vary", "Origin");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (origin && origin === env.BANDI_HR_VIEWER_ORIGIN) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    }
    function send(status, result) {
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(result));
    }

    try {
      if (origin && origin !== env.BANDI_HR_VIEWER_ORIGIN) throw new RequestError(403, "허용되지 않은 앱 주소입니다.");
      if (request.method === "OPTIONS") {
        response.writeHead(204).end();
        return;
      }
      const url = new URL(request.url, "http://localhost");
      const action = url.pathname.split("/").at(-1);
      if (request.method === "GET" && action === "schedule") {
        send(200, await db("bandihr_schedule_months?select=month_key,revision,uploaded_at&order=month_key.asc"));
        return;
      }
      if (request.method === "GET" && action === "month") {
        const month = url.searchParams.get("key");
        if (!monthPattern.test(month ?? "")) throw new RequestError(400, "월 형식을 확인해 주세요.");
        const [record] = await db(`bandihr_schedule_months?select=payload,revision,uploaded_at&month_key=eq.${month}`);
        if (!record) throw new RequestError(404, "게시한 근무표가 없습니다.");
        send(200, record);
        return;
      }
      if (request.method !== "POST") throw new RequestError(404, "요청을 찾을 수 없습니다.");
      if (action === "login") {
        const expected = env.BANDI_HR_ADMIN_PASSWORD;
        if (!expected) throw new RequestError(503, "관리자 비밀번호 설정을 확인해 주세요.");
        const password = (await readBody(request, 1024)).toString("utf8");
        const address = request.headers["x-vercel-forwarded-for"] || request.socket.remoteAddress || "unknown";
        if (!await db("rpc/bandihr_record_login_attempt", "POST", { address: hash(address) })) {
          throw new RequestError(429, "잠시 후 다시 시도해 주세요.");
        }
        if (!timingSafeEqual(Buffer.from(hash(password)), Buffer.from(hash(expected)))) {
          throw new RequestError(401, "관리자 비밀번호가 일치하지 않습니다.");
        }
        const token = randomBytes(32).toString("hex");
        await db("bandihr_admin_sessions", "POST", {
          token_hash: hash(token),
          expires_at: new Date(clock().getTime() + sessionDuration).toISOString(),
        });
        send(200, { token });
        return;
      }
      const bearer = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.authorization ?? "");
      if (!bearer) throw new RequestError(401, "관리자 로그인이 필요합니다.");
      const sessionFilter = `bandihr_admin_sessions?token_hash=eq.${hash(bearer[1])}`;
      if (action === "logout") {
        await db(sessionFilter, "DELETE");
        send(200, {});
        return;
      }
      if (action !== "upload") throw new RequestError(404, "요청을 찾을 수 없습니다.");
      const [session] = await db(`${sessionFilter}&select=expires_at`);
      if (!session || Date.parse(session.expires_at) <= clock().getTime()) {
        throw new RequestError(401, "관리자 로그인이 필요합니다.");
      }
      if (!uploadMonths(clock()).length) throw new RequestError(409, "엑셀 업로드는 2026년 12월부터 사용할 수 있습니다.");
      const contents = await readBody(request, maxWorkbookBytes);
      const receivedAt = clock();
      const eligible = uploadMonths(receivedAt);
      const monthPayloads = await parseUpload(contents, eligible);
      const revision = randomUUID();
      const saved = await db("rpc/bandihr_publish_months", "POST", {
        received_at: receivedAt.toISOString(),
        upload_revision: revision,
        month_payloads: monthPayloads,
      });
      if (!saved) throw new RequestError(409, "같은 달에 더 최근 업로드가 반영되었습니다. 필요하면 다시 올려 주세요.");
      const applied = Object.keys(monthPayloads);
      send(200, { applied, skipped: eligible.filter((month) => !applied.includes(month)) });
    } catch (error) {
      request.resume();
      if (!(error instanceof RequestError)) console.error(error);
      send(error.status ?? 500, { error: error.status ? error.message : "서버 처리 중 오류가 발생했습니다." });
    }
  };
}
