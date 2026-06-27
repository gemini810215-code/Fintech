# AI Stock Research Dashboard 手機完整修正版 v4

這版是手機可直接上傳 GitHub、部署 Vercel 的 4 檔案版本。

## 上傳檔案

只上傳以下 4 個檔案：

- server.js
- package.json
- vercel.json
- README.md

不要上傳 package-lock.json。

## 本版修正

- 修正 Vercel Serverless handler，避免 server.listen 在 Vercel 造成路由或函式異常。
- 修正手機走勢圖與 SVG 溢出問題。
- 加入台股中文名稱查詢：先查內建常用對照，再查 TWSE / TPEx 免費 OpenAPI，再 fallback Yahoo Search。
- 加入台股公開資料股價 fallback。
- 保留完整研究報告、財務資料、圖表、新聞、競爭對手、優勢風險、AI 評分與免責聲明。

## 部署

GitHub 上傳後，Vercel 會自動重新部署。

## 使用範例

AAPL、Apple、TSLA、NVDA、2330、2330.TW、台積電、台達電、鴻海、聯發科。

## 注意

本版本使用免費公開資料源，可能有延遲、缺漏或暫時不可用。畫面會顯示「資料暫時無法取得」，不會保證即時性，也不構成投資建議。
