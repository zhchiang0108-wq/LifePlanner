# LP-017 跨裝置驗收

在專案根目錄開啟新的 Windows PowerShell。以下步驟需要 Node.js 24、npm 及可執行 Linux 容器的 Docker。首次執行會下載鎖定的 npm 套件、Chromium 和 PostgreSQL 17 映像。

## Chromium 自動驗收

`compose.test.yml` 的 PostgreSQL 17 只接受本機 `127.0.0.1:55433` 的連線。下面的命令會為這次驗收建立獨立的 Compose 專案。LP-017 會啟動應用程式，建立各自獨立的桌面與行動瀏覽器工作階段，並以另一個帳號驗證資料隔離。

```powershell
node --version  # 確認為 v24.x
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci 失敗' }
npm.cmd exec -- playwright install chromium
if ($LASTEXITCODE -ne 0) { throw 'Chromium 安裝失敗' }

$plannerComposeProject = 'planner-lp017-' + [guid]::NewGuid().ToString('N')
try {
    docker compose -p $plannerComposeProject -f compose.test.yml up -d --wait
    if ($LASTEXITCODE -ne 0) { throw '測試資料庫啟動失敗' }
    $env:TEST_DATABASE_URL = 'postgresql://planner:local_test_only@127.0.0.1:55433/planner_test'

    npm.cmd run test:case -- LP-017
    if ($LASTEXITCODE -ne 0) { throw 'LP-017 驗收失敗' }
    npm.cmd run check
    if ($LASTEXITCODE -ne 0) { throw '全套回歸失敗' }
} finally {
    Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
    docker compose -p $plannerComposeProject -f compose.test.yml down --volumes
}
```

`npm run test:case -- LP-017` 執行指定驗收檔。`npm run check` 檢查型別並透過 `npm test` 執行 Node、性質測試及含 LP-017 的 Vitest 回歸。瀏覽器失敗時可在 `test-results/traces/` 查看已保留的 trace。

## Windows 與 Android 實機驗收

在同一個可信任的私人 Wi-Fi／區網連接 Windows 和 Android。以下命令用另一個 PostgreSQL 17 容器，以及只在此次驗收使用的資料與隨機密碼。Windows 應用程式只繫結到你選的區網位址，資料庫只繫結到 `127.0.0.1:55434`。請勿轉送連接埠或把這個 HTTP 驗收服務對外公開。若防火牆需要放行，僅允許可信任區網來源連入 TCP 3000。

```powershell
node --version  # 確認為 v24.x
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci 失敗' }
ipconfig
$plannerLanIp = Read-Host '輸入 Windows 連到同一區網的 IPv4 位址'
$plannerDbPassword = [guid]::NewGuid().ToString('N')

docker run --detach --rm --name life-planner-device-db `
    --publish 127.0.0.1:55434:5432 `
    --env POSTGRES_USER=planner `
    --env "POSTGRES_PASSWORD=$plannerDbPassword" `
    --env POSTGRES_DB=planner_device postgres:17
if ($LASTEXITCODE -ne 0) { throw '實機驗收資料庫啟動失敗' }

try {
    $plannerDbReady = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        docker exec life-planner-device-db pg_isready -h 127.0.0.1 -U planner -d planner_device
        if ($LASTEXITCODE -eq 0) {
            $plannerDbReady = $true
            break
        }
        Start-Sleep -Seconds 2
    }
    if (!$plannerDbReady) { throw '實機驗收資料庫未就緒' }

    $env:DATABASE_URL = "postgresql://planner:${plannerDbPassword}@127.0.0.1:55434/planner_device"
    $env:HOST = $plannerLanIp
    $env:PORT = '3000'
    $env:NODE_ENV = 'development'
    Write-Host "Windows 註冊：http://${plannerLanIp}:3000/register"
    Write-Host "Android 登入：http://${plannerLanIp}:3000/login"
    npm.cmd start
} finally {
    Remove-Item Env:DATABASE_URL, Env:HOST, Env:PORT, Env:NODE_ENV -ErrorAction SilentlyContinue
    Remove-Variable plannerDbPassword -ErrorAction SilentlyContinue
    docker stop life-planner-device-db
}
```

應用程式會自動建立資料表。保持 PowerShell 執行，兩台裝置分別開啟命令顯示的註冊與登入網址。完成後按 `Ctrl+C` 停止應用程式，`finally` 會停止並移除本次驗收的資料庫容器。如果視窗已關閉而同名容器仍在，執行 `docker stop life-planner-device-db` 清理。

實機驗收待執行，逐項記錄結果。

- [ ] Windows 註冊一個驗收帳號，Android 登入同一帳號。從 Windows 新增今日行程，重新整理 Android 後核對日曆與日行程清單的名稱與時段。
- [ ] 在 Android 編輯並隱藏該行程，重新整理 Windows 後確認日／週行事曆不顯示該行程、日／週清單仍保留行程與隱藏標記。行程仍隱藏時，嘗試新增與它重疊的行程，核對衝突提示中的隱藏行程名稱與時段，取消儲存並重新整理以確認新行程未寫入。最後在 Windows 恢復顯示，再重新整理 Android 核對。
- [ ] 在 Android 新增待辦並指定時段，重新整理 Windows 後核對清單。保持待辦未完成以驗證提醒。
- [ ] 設定今日行程與未完成待辦的提醒時間。在到期前及到期後查看兩端的「到期提醒」，核對提醒名稱與顯示時機，並確認重新整理後仍能讀取已到期提醒。提醒驗證完成後，從 Windows 將待辦標記完成，再重新整理 Android 確認完成狀態。
- [ ] 在 Android 用快速記帳新增今日支出，重新整理 Windows 後核對支出清單的日期、類別和金額，以及今日支出總額。
- [ ] 開啟獨立的無痕視窗，註冊另一個驗收帳號，確認清單、到期提醒和支出只有該帳號自己的資料。

記錄 Windows 和 Android 的裝置、作業系統與瀏覽器版本、驗收日期、每項結果及失敗時的重現步驟。請勿在紀錄中填寫密碼或工作階段資料。
