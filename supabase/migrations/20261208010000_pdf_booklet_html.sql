-- /pdf の保存と再ダウンロード（キュー #591）：Storage の pdf-exports に、冊子の印刷用 HTML（text/html）を置けるようにする
--
-- 20261208000000_account_base.sql を、この項目より前に適用済みの環境向けの差分（SQL Editor に貼って1回実行。何度実行しても同じ結果）。
-- これから新しく適用する環境は、account_base.sql の側が最初から text/html を含むので、このファイルは不要（流しても害はない）。
--   - 保存するのは生成した冊子の印刷用 HTML。PDF ファイル本体は作らない（保存方式は本人決定 2026-12-09）。
--   - バケツ・方針（自分のフォルダ {user_id}/ の中だけ）・1ファイル20MB の上限は変えない。許す形式に text/html を足すだけ。
update storage.buckets
   set allowed_mime_types = array['application/pdf', 'text/html']
 where id = 'pdf-exports';
