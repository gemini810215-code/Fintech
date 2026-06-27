# AI Stock Research Dashboard v5

這版是針對手機上傳與 Vercel 部署設計的完整版本，只需要 4 個檔案：

- server.js
- package.json
- vercel.json
- README.md

## v5 修正重點

- AI 分數改為依每檔股票的資料動態計算，不再所有股票同分。
- 評分會參考：年度財務資料、股價一年趨勢、三個月動能、最大回撤、波動度、本益比、市值、新聞情緒與資料信心。
- 若財報抓不到，不會用固定假資料；會明確標示資料不足，並降低資料信心分數。
- 股價走勢增加 Yahoo Finance 失敗後的 Stooq fallback。
- 台股支援中文搜尋：台積電、台達電、鴻海、聯發科等，也會嘗試 TWSE / TPEx 公開資料搜尋。
- 競爭對手總結改為根據實際同業 PE / 成長資料動態產生。
- 移除假的歷史本益比推估，不再用固定曲線冒充資料。

## 部署方式

1. 解壓縮 ZIP。
2. 上傳這 4 個檔案到 GitHub：
   - server.js
   - package.json
   - vercel.json
   - README.md
3. 到 Vercel 重新 Deploy。

不要上傳 package-lock.json。

## 注意

本版本是免費免 API Key 版本，資料源使用公開端點。公開端點可能會延遲、缺資料或暫時失效；系統會顯示「資料暫時無法取得」，不會用假資料冒充。

本平台提供之內容僅作為研究與資訊整理參考，不構成任何投資建議。投資有風險，請自行判斷並諮詢專業人士。
