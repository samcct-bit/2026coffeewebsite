# 咖啡資料管理與復原

公開集合 coffee_roasts 只放審核過的展示欄位。舊版原始檔已轉存 coffee_publication_history 的 versions 子集合。後台「歷史備份與復原」可依待補豆名、失敗批次、舊版公開紀錄篩選。選批次後按「公開版歷史」，在「查看封存原始資料」核對內容。缺少豆名時須補名，復原只會建立私有草稿。若已有草稿，復原前會先封存原稿。

一般下架只停止網站展示。若需撤回公開資料，請先核實備份，使用後台移除並確認已封存，再視需要從歷史復原私有草稿。外部分享快取可能仍留有先前預覽。

## Windows 備份

以已獲授權的 Firebase CLI 帳號、Node 24 執行。預先在個人目錄建立只有本人可讀寫的 CoffeeBackups 資料夾，放在儲存庫外。

```powershell
node tests/coffee-backup.cjs
```

工具以同一讀取時間取得 my-teaching-tools-01 預設 Firestore 資料庫的咖啡主集合及子集合，包含文件內的壓縮照片、所有歷史版本與杯測。另存當下線上 Firestore 規則及 SHA-256 檢查碼。檔案含私有資料，請使用加密磁碟並另外保留異地副本。不要上傳 Git 或放入網站。未同步的瀏覽器待送資料、原始相機檔、Firebase Auth、服務憑證和其他專案集合不在備份範圍內。

## 離線復原演練

使用 Java 21 和 Firebase CLI，以最新備份在空白的本機模擬器逐筆還原與比對。指令不會寫入正式資料庫。

```powershell
$file = Get-ChildItem "$HOME/CoffeeBackups/coffee-*.json" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
firebase emulators:exec --only firestore --project demo-coffee-security "node tests/coffee-restore-drill.cjs `"$($file.FullName)`""
```

每次大批匯入前後均保留一份新備份。復原應比對文件路徑與欄位內容，伺服器建立時間及更新時間會重新產生。tests/legacy-governance.cjs 為一次性舊資料移轉工具，已完成移轉，勿用於日常備份或復原。

## 每日備份與現場操作

Windows 工作排程器的 CoffeeWebsite-DailyBackup 在這台電腦每天 22:00 使用目前登入者執行。錯過時於可用時補跑，登入也會檢查當天是否已有備份。失敗時每 30 分鐘重試，最多 3 次。排程使用本機 Firebase CLI 的登入狀態。電腦長期關機、未登入、磁碟已滿或憑證過期都可能中斷備份。可在個人資料夾 CoffeeBackups 的 daily.log 檢查結果。需重裝時可在儲存庫根目錄執行 tests/install-coffee-backup.ps1。

現在包含 coffee_batch_days 與 coffee_reminders。若再新增集合，請同步更新 tests/coffee-backup.cjs 的 roots 並演練復原。完整備份只涵蓋咖啡 Firestore 資料與規則，不含 Cloudflare 裝置訂閱、金鑰、登入帳戶或未送出的瀏覽器資料。檔案不自動刪除，應定期查看空間並保留加密異地副本。

同一台烘豆機在同一天獨立編號。舊機型保留原文，不推定盧貝斯 1kg 全熱風就是 1.2kg 近紅外線。各裝置請重新載入新版再記錄。選照片並核對後按儲存，等畫面顯示回讀確認才代表雲端保存完成。網路中斷時請回到原裝置同一瀏覽器，保留網站資料，在快速記錄重試原筆或下載照片。後台 roast_db.html#photo 可跨日期查看雲端照片草稿。
