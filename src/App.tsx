import { useEffect } from "react";
import { HashRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { useTodayRoute } from "./hooks/useTodayRoute";
import { useToday } from "./hooks/useToday";
import { shiftIsoDate } from "./lib/date";
import { CalendarPage } from "./pages/CalendarPage";
import { AdminPage } from "./pages/AdminPage";
import { SummaryPage } from "./pages/SummaryPage";
import { getDayFromData, isValidIsoDateInData, useScheduleData } from "./lib/schedule";

import { refreshUploadedSchedule } from "./lib/uploadSchedule";

function DateRoutePage() {
  const schedule = useScheduleData();
  const params = useParams<{ date: string }>();
  const date = params.date;
  return <SummaryPage day={date && isValidIsoDateInData(schedule, date) ? getDayFromData(schedule, date) : null} />;
}

function AppRoutes() {
  const today = useToday();
  useTodayRoute(today);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void refreshUploadedSchedule().catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [today]);
  const schedule = useScheduleData();

  return (
    <Routes>
      <Route path="/" element={<SummaryPage day={getDayFromData(schedule, today)} />} />
      <Route path="/tomorrow" element={<SummaryPage day={getDayFromData(schedule, shiftIsoDate(today, 1))} />} />
      <Route path="/date/:date" element={<DateRoutePage />} />
      <Route path="/calendar" element={<CalendarPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}
