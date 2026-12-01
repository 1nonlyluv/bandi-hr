# 근무표 엑셀 업로드 운영

기존 GitHub Pages 주소에서 첫 카드 오른쪽의 메뉴를 열고 **관리자 로그인 → 엑셀 업로드**를 선택합니다. 한국 시간 기준 2026년 12월 1일부터 최대 4 MiB의 `.xlsx`를 게시할 수 있습니다.

- 같은 달의 탭 이름으로 `1월`, `27년 1월`, `2027년 1월`을 지원합니다. 연도가 적힌 탭은 대상 연도와 일치해야 합니다.
- 평소에는 당월만 교체합니다. 마지막 7일에는 다음 달도 검사하고, 날짜가 모두 있고 근무일마다 근무표 입력이 있는 경우 함께 게시합니다. 이전 달은 보존됩니다.
- 게시 내용은 앱을 열거나 돌아올 때 내려받습니다. 열어 둔 화면은 1분마다 새 버전을 확인합니다.
- 관리자 비밀번호는 근무표 API의 Vercel Production 환경 변수에서 관리합니다. 로그인은 30분 동안 유지됩니다.

12월 v.2부터는 웹앱에서 게시합니다. 첫 업로드 전까지 기존 12월 v.1이 표시됩니다.

## 배포 구성

| 위치 | 설정 |
| --- | --- |
| Supabase SQL Editor | `supabase/bandihr-workbook.sql` 실행. 근무표 전용 `bandihr_*` 테이블·함수를 추가합니다. |
| Vercel 프로젝트 | `bandihr-workbook-api`. 저장소 루트에서 `vercel deploy --prod`로 API를 배포합니다. |
| Vercel Production 환경 변수 | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BANDI_HR_ADMIN_PASSWORD`, `BANDI_HR_VIEWER_ORIGIN=https://1nonlyluv.github.io` |
| GitHub Actions 저장소 변수 | `VITE_BANDI_HR_UPLOAD_API`에 Vercel API 기본 주소를 설정하고 Pages 워크플로를 실행합니다. |

Supabase 키와 비밀번호는 Vercel 서버 환경 변수에 둡니다. `GET /api/schedule`과 `GET /api/month`는 기존 근무표 뷰어와 동일하게 열람용으로 공개됩니다. 관리자 로그인·업로드는 API에서 검증합니다. Vercel과 Supabase에 엑셀 원본을 보관하는 대신, 게시 대상 탭에서 변환한 근무표를 Supabase에 저장합니다.

로컬 통합 검증은 `node --test scripts/vercel-workbook-api.test.mjs`로 실행합니다.
