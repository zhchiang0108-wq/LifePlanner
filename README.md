# Life Planner

用繁體中文安排每天的行程、待辦和支出。打開「今日總覽」就能看到接下來的安排，切換到週曆或月曆可以調整計畫，再用每週回顧整理進度。

**[v0.1.0 預發布版](https://github.com/zhchiang0108-wq/LifePlanner/releases/tag/v0.1.0)** 適合在自己的電腦試用。這是需要自行啟動的網頁應用，資料存放在自己的 PostgreSQL。請優先用測試資料，現階段不建議直接對外開放註冊。

## 用 Docker Compose 試用

1. 安裝含 Compose v2 的 Docker。Windows 可使用 Docker Desktop 的 Linux 容器模式。
2. 下載 [LifePlanner-v0.1.0.zip](https://github.com/zhchiang0108-wq/LifePlanner/releases/download/v0.1.0/LifePlanner-v0.1.0.zip)，解壓縮後開啟含有 `compose.yaml` 的資料夾。
3. 在這個資料夾建立純文字檔 `.env`。填入一行 `PLANNER_DB_PASSWORD=`，在等號後加上自行產生的至少 24 位隨機英數字。請保留這份檔案，勿使用個人登入密碼。
4. 在同一資料夾執行下列指令。第一次啟動會下載映像檔並安裝套件。

```sh
docker compose up --build -d
```

開啟 [註冊頁面](http://127.0.0.1:3000/register)，用電子郵件和 12–128 字元的密碼建立試用帳號。之後可從 [登入頁面](http://127.0.0.1:3000/login) 回到自己的資料。每個能連到服務的人都可以自行註冊。

| 操作 | 指令或設定 |
| --- | --- |
| 查看啟動狀態 | `docker compose ps` |
| 查看啟動錯誤 | `docker compose logs --tail 50 app db` |
| 停止並保留資料 | `docker compose down` |
| 再次啟動 | `docker compose up -d` |
| 3000 連接埠已被占用 | 在 `.env` 另加一行 `PLANNER_PORT=3001`，重新啟動並改用 3001 |

Compose 只在本機開放網頁，資料庫不對外開放。資料保存在 `life-planner_planner-data` 磁碟區。**移除磁碟區會刪除資料**。第一次啟動後，單改 `.env` 不會更新資料庫內的密碼。升級前請先備份資料庫和設定。

## 第一次使用

- **行事曆**　點空白時段新增行程。日曆和週曆可拖動單次行程，以 15 分鐘為單位改期或調整長度。檢查新時間後按「儲存行程」。遇到重疊會先提示。
- **待辦與提醒**　可先記下尚未排定時間的工作。提醒會在頁面開啟時顯示，回到頁面時會補查到期項目。請勿依賴關閉瀏覽器後的系統通知。
- **記帳與回顧**　以日期和類別記錄支出，用搜尋和每週回顧找回紀錄。

時間以台北時區顯示。全天及重複行程使用編輯表單。手機瀏覽器可使用觸控介面，預設的本機部署只供同一台電腦瀏覽。

## 使用現有的 PostgreSQL

已安裝 Node.js 24、npm 和 PostgreSQL 17 的使用者可略過 Docker。建立獨立的空資料庫，讓應用程式帳號有權建立及更新資料表和索引。將專案根目錄的 `.env` 設為以下格式，替換帳號、密碼及資料庫名稱。連線字串內的特殊字元需做 URL 編碼。

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/planner
```

```sh
npm ci --omit=dev
npm start
```

啟動後同樣使用 [本機註冊頁面](http://127.0.0.1:3000/register)。預設 `HOST=127.0.0.1`、`PORT=3000`。請在本機試用時使用預設設定。

## 回報問題

請在 [Issues](https://github.com/zhchiang0108-wq/LifePlanner/issues) 附上版本、瀏覽器、操作步驟與預期結果。這是公開頁面，請遮蔽電子郵件、行程、支出與其他個人資料，並保留密碼、連線字串和 Cookie 於本機。
