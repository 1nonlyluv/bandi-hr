import { useEffect, useRef, useState } from "react";
import { isUploadAdmin, loginUploadAdmin, logoutUploadAdmin, publishWorkbook } from "../lib/uploadSchedule";

export function UploadMenu() {
  const [open, setOpen] = useState(false);
  const [admin, setAdmin] = useState(isUploadAdmin);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [uploadFailed, setUploadFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const login = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  async function run(action: () => Promise<void>, isUpload = false) {
    setBusy(true);
    setMessage(isUpload ? "엑셀 업로드 중…" : "");
    setUploadFailed(false);
    try {
      await action();
    } catch (error) {
      const reason = error instanceof Error ? error.message : "요청을 처리하지 못했습니다.";
      setUploadFailed(isUpload);
      setMessage(isUpload ? `엑셀 업로드 실패 · ${reason}` : reason);
    } finally {
      setAdmin(isUploadAdmin());
      setBusy(false);
    }
  }

  return (
    <>
      <div className="upload-menu" ref={root}>
        <button
          type="button"
          ref={toggle}
          className="upload-menu-toggle"
          aria-label="관리자 메뉴"
          aria-expanded={open}
          disabled={busy}
          onClick={() => {
            setAdmin(isUploadAdmin());
            setOpen(!open);
          }}
        >
          <span aria-hidden="true" />
        </button>
        {open && (
          <div className="upload-menu-panel">
            {admin ? (
              <>
                <button type="button" onClick={() => { setOpen(false); filePicker.current?.click(); }}>엑셀 업로드</button>
                <button type="button" onClick={() => {
                  setOpen(false);
                  void run(logoutUploadAdmin);
                }}>관리자 종료</button>
              </>
            ) : (
              <button type="button" onClick={() => {
                setOpen(false);
                setMessage("");
                setUploadFailed(false);
                login.current?.showModal();
                input.current?.focus();
              }}>관리자 로그인</button>
            )}
          </div>
        )}
        <input
          ref={filePicker}
          type="file"
          accept=".xlsx"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            void run(async () => {
              if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error(".xlsx 파일을 선택해 주세요.");
              const result = await publishWorkbook(file);
              const applied = `${result.applied.join(", ")} 반영 완료`;
              const skipped = result.skipped.length ? ` · ${result.skipped.join(", ")} 탭 없음 또는 입력 미완료` : "";
              const refresh = result.refreshed ? "" : " · 화면 갱신에 실패했습니다. 새로고침해 주세요.";
              setMessage(applied + skipped + refresh);
            }, true);
          }}
        />
        <dialog ref={login} className="upload-login" aria-label="관리자 로그인" onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => {
          if (input.current) input.current.value = "";
          toggle.current?.focus();
        }}>
          <form onSubmit={(event) => {
            event.preventDefault();
            const password = input.current?.value ?? "";
            void run(async () => {
              await loginUploadAdmin(password);
              login.current?.close();
              setOpen(true);
            });
          }}>
            <label htmlFor="bandi-upload-password">관리자 비밀번호</label>
            <input id="bandi-upload-password" type="password" ref={input} required autoComplete="current-password" />
            <p role="status">{login.current?.open ? message : ""}</p>
            <div>
              <button type="button" onClick={() => { setMessage(""); login.current?.close(); }} disabled={busy}>취소</button>
              <button type="submit" disabled={busy}>로그인</button>
            </div>
          </form>
        </dialog>
      </div>
      <div className={`upload-status${uploadFailed ? " upload-error" : ""}`} role={uploadFailed ? "alert" : "status"}>{!login.current?.open ? message : ""}</div>
    </>
  );
}
