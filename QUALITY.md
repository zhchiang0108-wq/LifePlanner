# Life Planner 介面與測試品質

最新的品質門檻、測試範圍及驗證紀錄見 [Phase 1](docs/quality/phase-1.md)。下文保留第一次量測，供後續比較。

本次紀錄對應 [#15](https://github.com/zhchiang0108-wq/LifePlanner/issues/15) 與 [1c5b60a](https://github.com/zhchiang0108-wq/LifePlanner/commit/1c5b60a91023746c19edc5932feb1ec3463a55e5)。保留 LP-001 至 LP-017 的驗收檔案與證據，另外新增 10 項領域測試與 2 項瀏覽器測試。本機完整回歸與覆蓋率量測各通過 43 項測試，包含 16 項單元、2 項性質及 25 項 Vitest 測試。

## 操作預覽

![桌面今日總覽、快速新增與行事曆](docs/quality/desktop-home.png)

[手機首頁](docs/quality/mobile-home.png) · [登入畫面](docs/quality/sign-in.png)

- 頁首提供六個區塊連結，按 Enter 可將鍵盤焦點移到區塊標題。首頁可直接新增行程、待辦和支出。
- 行事曆首次開啟時從台北當前時間的前一小時開始顯示，起始位置限制在 08:00 至 18:00，仍可捲動到全天。手機週曆可橫向捲到星期日，頁面本身維持螢幕寬度。
- [導覽驗收](app/acceptance/quality-ui.test.ts)使用 Chromium 桌面與 Pixel 7 模擬環境。截圖取自測試帳號與固定日期的示範資料。Android 實機觸控與跨實機同步仍待驗證。

[舊版驗收](https://github.com/zhchiang0108-wq/LifePlanner/actions/runs/49207230777)在登入及資料載入成功後找不到「主要導覽」，預期 1 個、實際 0 個。[新版驗收](https://github.com/zhchiang0108-wq/LifePlanner/actions/runs/49208024714)沿用相同斷言，確認導覽、鍵盤焦點、新增行程與手機週曆操作。

## 覆蓋率

| 指標 | 已執行／總計 | 百分比 |
| --- | ---: | ---: |
| 行 | 751／804 | 93.40% |
| 分支 | 745／867 | 85.92% |
| 敘述 | 961／1,077 | 89.22% |
| 函式 | 305／327 | 93.27% |

[各檔案與未執行行號](docs/quality/coverage.txt)涵蓋 `app/` 和 `src/` 的 19 個 TypeScript／TSX 檔案，排除測試與型別宣告檔。Istanbul 在暫存副本插入計數器，合併 Node、Vitest、Chromium 紀錄，每個位置只記有無命中。CSS 與版面品質由截圖和瀏覽器操作另行檢查。

初次量測發現每週回顧缺少延期失敗後的驗證。[補上的測試](app/acceptance/weekly-review-stale-selection.test.ts)用兩個獨立登入工作階段操作同一帳號。第二個工作階段先移走一項待辦，第一個工作階段的批次延期應收到 409、重新載入清單、取消勾選，並保持另一項待辦的資料不變。每週回顧的行覆蓋率由 41／52 增至 47／52。

接下來最值得補測的是延期失敗後連重新載入也失敗的提示、重疊延期確認及登出。驗收直接呼叫 `startApp`，因此 `app/main.ts` 的正式啟動、環境變數錯誤與關閉訊號均未命中。

## 變異測試

| 變異範圍 | 原有單元與性質測試偵測數 | 補測後偵測數 | 存活數 | 分數 |
| --- | ---: | ---: | ---: | ---: |
| 時段重疊 | 10／10 | 10／10 | 0 | 100.00% |
| 支出金額與日期 | 0／85 | 81／85 | 4 | 95.29% |
| 每週重複行程 | 0／123 | 119／123 | 4 | 96.75% |
| 合計 | 10／218 | 210／218 | 8 | 96.33% |

原本的 Stryker 設定只量測時段重疊，該模組已達 10／10。表中兩輪都擴大到相同的 218 個變異，第一輪只執行原本的重疊測試，第二輪加入[支出](tests/expense-values.test.ts)和[重複行程](tests/recurrence.test.ts)的單元測試。這個分數只代表表列三個模組與指定測試，未納入 API 或瀏覽器測試。

本機使用 StrykerJS 10.0.0。209 個變異由測試失敗偵測，另 1 個將日期遞增改成遞減，觸發測試程序的 3 秒逾時。命令執行器將它計入 Killed。Windows 工作階段在兩份完整報告寫出後仍未退出，已結束殘留程序，統計取自 JSON。專案的 npm 指令沿用 StrykerJS 10.1.1，重跑時應以該次輸出的變異清單為準。

[8 個存活變異與逾時明細](docs/quality/mutation.json)保留在分母中。在目前接受的 JSON 輸入下，以下變異可能等價，尚未形式化證明。

- 兩個物件型別檢查移除後，後續欄位驗證仍會拒絕不合格式的基本型別。
- 四個日期正規表示式分別移除開頭或結尾限制，後續仍將 ISO 日期轉回字串並逐字比對。
- 支出移除 UTC 午夜後綴後，標準日期字串仍按 UTC 解析。
- 重複星期移除七天上限後，星期值仍須在 0 至 6 之間且不能重複。

## 如何重跑

依 [README](README.md) 準備 Node.js 24、`npm ci`、Chromium 與獨立的 PostgreSQL 測試資料庫，將 `TEST_DATABASE_URL` 指向該資料庫。首次量測需要連線取得測試工具。

| 指令 | 用途與輸出 |
| --- | --- |
| `npm run check` | 型別檢查與完整回歸。設定 `PLANNER_SCREENSHOTS=1` 可另存三張預覽至 `test-results/ui/`。 |
| `npm run test:coverage` | 首次在 `test-results/coverage-tools/` 安裝指定版本的 Istanbul，將摘要、JSON 和 LCOV 寫入 `test-results/coverage/`。 |
| `npm run test:mutation` | 以固定 fast-check seed 20261213 執行三個模組的變異測試，將 HTML 和 JSON 寫入 `reports/mutation/`。不需要資料庫。 |

GitHub Actions 的 Planner regression 在 PR 或手動執行且未指定案例時，產生 `planner-ui`、`planner-coverage` 和 `planner-mutation` 三份產物。一般分支推送維持回歸檢查，指定案例的 TDD 流程維持原有驗收方式。
