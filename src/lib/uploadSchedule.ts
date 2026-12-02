import type { DaySummary, MonthSummary, ScheduleData } from "../types";

type MonthVersion = { revision: string; uploaded_at: string };
type PublishedMonth = MonthVersion & { payload: { month: MonthSummary; days: DaySummary[] } };

const apiUrl = import.meta.env.VITE_BANDI_HR_UPLOAD_API?.replace(/\/$/, "");
let adminToken: string | undefined;
let published: ScheduleData | null = null;
let refreshInProgress: Promise<void> | undefined;
let cachedMonths = new Map<string, PublishedMonth>();
const listeners = new Set<() => void>();

export function subscribeUploadedSchedule(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getUploadedSchedule() {
  return published;
}

async function api<T>(route: string, options: RequestInit = {}): Promise<T> {
  if (!apiUrl) throw new Error("엑셀 업로드 서버가 설정되지 않았습니다.");
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/${route}`, {
      ...options,
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new Error("엑셀 업로드 서버에 연결하지 못했습니다.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    if (response.status === 401 && route !== "login") adminToken = undefined;
    if (response.status === 413) throw new Error("4 MiB 이하의 .xlsx 파일을 선택해 주세요.");
    throw new Error(data?.error ?? "엑셀 업로드 서버 응답을 확인해 주세요.");
  }
  return data as T;
}

async function loadPublishedMonths() {
  const index = await api<Array<MonthVersion & { month_key: string }>>("schedule");
  if (index.length === cachedMonths.size && index.every((row) =>
    row.revision === cachedMonths.get(row.month_key)?.revision)) return;

  const next = new Map<string, PublishedMonth>();
  const jobs = index.slice();
  const workers = Array.from({ length: Math.min(4, jobs.length) }, async () => {
    for (let row = jobs.shift(); row; row = jobs.shift()) {
      const { month_key: key, revision } = row;
      const cached = cachedMonths.get(key);
      const month = cached?.revision === revision ? cached : await api<PublishedMonth>(`month?key=${key}`);
      if (month.revision !== revision) throw new Error("근무표가 갱신되었습니다.");
      next.set(key, month);
    }
  });
  await Promise.all(workers);
  cachedMonths = next;
  const months = index.map(({ month_key }) => next.get(month_key)!);
  const generatedAt = index.map((row) => row.uploaded_at).sort().at(-1);
  published = generatedAt ? {
    generatedAt,
    sourceGeneratedAt: generatedAt,
    sourceFile: "엑셀 업로드",
    months: months.map(({ payload }) => payload.month),
    days: months.flatMap(({ payload }) => payload.days),
  } : null;
  listeners.forEach((listener) => listener());
}

export async function refreshUploadedSchedule() {
  if (!apiUrl) return;
  refreshInProgress ??= loadPublishedMonths().finally(() => { refreshInProgress = undefined; });
  await refreshInProgress;
}

export function isUploadAdmin() {
  return Boolean(adminToken);
}

export async function loginUploadAdmin(password: string) {
  const result = await api<{ token: string }>("login", { method: "POST", body: password });
  adminToken = result.token;
}

export async function logoutUploadAdmin() {
  const token = adminToken;
  adminToken = undefined;
  if (token) await api("logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
}

export async function publishWorkbook(file: File) {
  if (file.size > 4 * 1024 * 1024) throw new Error("4 MiB 이하의 .xlsx 파일을 선택해 주세요.");
  const result = await api<{ applied: string[]; skipped: string[] }>("upload", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: file,
  });
  await refreshInProgress?.catch(() => {});
  const refreshed = await refreshUploadedSchedule().then(() => true, () => false);
  return { ...result, refreshed };
}
