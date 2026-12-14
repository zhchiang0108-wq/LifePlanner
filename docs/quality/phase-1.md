# Phase 1 測試與品質門檻

[需求 #17](https://github.com/zhchiang0108-wq/LifePlanner/issues/17) · [PR #18](https://github.com/zhchiang0108-wq/LifePlanner/pull/18) · [原始量測](../../QUALITY.md)

## 回歸與覆蓋率

完整回歸包含型別檢查與 72 項測試，分為 27 項單元、8 項性質、6 項門檻測試、31 項 Vitest 應用測試。視覺和無障礙檢查另外執行。覆蓋率重跑單元、性質和應用測試，共 66 項。門檻測試本身不計入產品覆蓋率。

| 指標 | [原始量測](coverage.txt) | [擴充後](phase-1-coverage.txt) | 必須達到 |
| --- | ---: | ---: | ---: |
| 行 | 93.40% | 778／811（95.93%） | 95% |
| 分支 | 85.92% | 802／869（92.28%） | 90% |
| 敘述 | 89.22% | 1,016／1,083（93.81%） | 追蹤 |
| 函式 | 93.27% | 312／329（94.83%） | 追蹤 |

[LP-018](../../app/acceptance/phase-acceptance.test.ts) 使用獨立資料庫 schema 驗證登入失敗與登出、延期重疊確認、延期和重載同時失敗、API 拒絕寫入、轉成每週系列及保留無效支出草稿。以暫時更名測試資料表重現故障，結束時還原，僅可連接可丟棄的測試資料庫。伺服器直接呼叫 startApp，正式入口 app/main.ts 的啟停及部分前端錯誤處理仍未覆蓋。

## 變異測試與實際修復

[LP-019 的 StrykerJS 10.1.1 報告](https://github.com/zhchiang0108-wq/LifePlanner/actions/runs/49286924284/job/151643933088)涵蓋七個模組。先前量測的三個模組維持 210／218。新範圍共 **327／336（97.32%）**，含 326 個測試失敗與 1 個逾時，整體門檻為 90%。

| 模組 | 偵測／全部 | 存活 |
| --- | ---: | ---: |
| 時段重疊 | 10／10 | 0 |
| 支出 | 81／85 | 4 |
| 每週重複 | 119／123 | 4 |
| 日期轉換 | 26／26 | 0 |
| 行事曆分欄 | 51／52 | 1 |
| 提醒篩選及排序 | 25／25 | 0 |
| 更新計時 | 15／15 | 0 |

排程測試發現，1970 年以前若兩筆行程重疊，第三筆剛好接在結束時，原本第三筆只占一半欄寬。[重現測試](https://github.com/zhchiang0108-wq/LifePlanner/commit/7cf5ddfb9549228673dc30079ab838a85b1f146b)預期一欄、實際兩欄。[修正](https://github.com/zhchiang0108-wq/LifePlanner/commit/8ec5f0dcddfa7845528b4d1347f07f15300987da)將初始結束時間從 0 改為負無限，讓負時間戳也能正確分組。

九個存活變異全數保留在分母。支出和週期的八個涉及重複型別防護、日期格式與星期數量限制，詳見[首次分析](../../QUALITY.md)。新增的分欄變異修改初始欄位陣列，第一筆有效行程進入時就會重設，空清單也沒有可見輸出。這些可能等價，未經形式化證明。逾時項目把日期遞增改為遞減。完整明細見[變異清單](phase-1-mutation.json)。

## 其他自動檢查

- **LP-020** 使用 fast-check 產生 1,900 組輸入。重疊兩項各 500 組，日期、金額和排程共六項各 150 組。用公曆閏年規則、台北時區、十進位字串換算與按星期推算獨立核對。失敗時以 FC_SEED、FC_PATH 和單一測試名稱重播。
- **LP-021** 固定時鐘、瀏覽器設定、資料與字型。移動登入表單 16 像素的負向驗證產生 6,724 個差異像素。Windows 和 Linux 的字體及原生表單元件渲染不同，依平台分別保存[基準圖](../../tests/visual/baselines)，不放寬 pixelmatch 的 0.06 色差門檻。差異像素必須為零。更新基準前應先檢視新舊畫面及差異。僅本機可設定 PLANNER_UPDATE_VISUAL_BASELINES=1 重建所屬平台的基準，CI 禁止更新。
- **LP-022** axe-core 執行 WCAG 2.0／2.1 A、AA 標籤的規則。登入、桌面與手機皆為零項已判定違規。兩種首頁仍有 color-contrast 需人工複核。手機日期最低取樣對比由 3.99:1 改善至 7.09:1，另以瀏覽器檢查鍵盤聚焦的新增按鈕可出現在既有行程上方。這些檢查未涵蓋完整的讀屏器或 Android 實機操作。

## LP-023 合併流程

依 [README](../../README.md) 設定 Node.js 24、Chromium 和獨立的 TEST_DATABASE_URL。依序執行 npm run check、npm run test:visual、npm run test:accessibility、npm run test:coverage 及 npm run test:mutation。門檻單測可用 npm run test:gate 單獨執行。

PR 的 planner-quality 要求 tests 和 mutation 兩個工作均成功。[首次 Linux 驗證](https://github.com/zhchiang0108-wq/LifePlanner/actions/runs/49286400413)因共用 Windows 畫面而失敗，確認其他測試通過時視覺差異仍能阻擋自動合併。覆蓋率直接比較命中數與總數，缺漏、空樣本及四捨五入後才達標的結果均拒絕。失敗時可從 planner-ui-checks 取得畫面差異及 axe JSON，從 planner-coverage 和 planner-mutation 查看量測明細。

對話開發迴圈只合併最新 PR 提交已通過 planner-quality 的版本。若要讓 GitHub 也強制執行，儲存庫管理員須在 main 的啟用中分支規則將 planner-quality 設為必要狀態檢查。一般 push 和指定 TDD 階段保留原本的獨立流程。
