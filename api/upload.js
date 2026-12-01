import { createWorkbookApi } from "../scripts/vercel-workbook-api.mjs";

process.env.TZ = "Asia/Seoul";
export default createWorkbookApi();
