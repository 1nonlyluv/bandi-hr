# 근태 관리 웹사이트

## 실행
```sh
source ~/.zshrc
bun install
bun run dev
```

## 근무표 업데이트와 웹 배포

12월 v.2부터는 웹앱의 **관리자 로그인 → 엑셀 업로드**에서 게시합니다. [운영 안내](docs/MONTHLY-WORKBOOK-UPLOAD.md)를 참고하세요.

GitHub Actions는 앱 코드를 배포할 때 12월 v.1까지의 고정 엑셀 사본을 기본 근무표로 사용합니다. 웹앱에서 게시한 월은 Supabase에서 가져옵니다. 로컬 개발에서는 기존처럼 `dev`, `build` 실행 시 데이터를 생성합니다.

## 데스크톱 앱
현재 데스크톱 빌드는 macOS 전용이며, 웹 앱을 로컬 `.app` 번들로 만든다.

```sh
bun run desktop:build
```

빌드 결과물은 `desktop/build/BandiHR.app`에 생성된다.

개발 모드로 데스크톱 창을 띄우려면 아래 명령을 사용한다.

```sh
bun run desktop:dev
```
