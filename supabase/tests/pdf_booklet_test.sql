-- /pdf の保存（キュー #591）の DB 検証：pdf-exports バケツが冊子の HTML を受け付け、非公開・20MB・自分のフォルダだけのまま
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql →（任意）20261208010000_pdf_booklet_html.sql → このファイル
\set ON_ERROR_STOP 1
do $$
declare b record;
begin
  select * into b from storage.buckets where id = 'pdf-exports';
  assert b.public = false, 'pdf-exports は非公開';
  assert b.file_size_limit = 20971520, '1ファイル20MB の上限は変えない';
  assert 'text/html' = any (b.allowed_mime_types) and 'application/pdf' = any (b.allowed_mime_types), 'text/html（冊子の印刷用 HTML）と application/pdf を受け付ける';
  assert array_length(b.allowed_mime_types, 1) = 2, '許す形式はこの2つだけ';
  raise notice 'PASS pdf-exports：非公開・20MB・text/html と application/pdf だけ';
  assert (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'pdf_exports_own_%') = 3, '自分のフォルダだけの方針（select・insert・delete）は変えない';
  raise notice 'PASS 自分のフォルダだけの方針は変わらない';
  raise notice 'ALL PASS';
end $$;
