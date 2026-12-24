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
