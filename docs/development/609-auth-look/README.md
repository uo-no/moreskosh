# #609 認証画面の見た目（前後比較）

キュー #609 の PR に貼る比較画像。対象は /account の未ログイン画面と /prep のログイン案内画面。

- `marks.png`：ロゴマークの候補（現行・A 面の本・B 太線の本・C 面＋流れ）を実サイズ 52px（2倍で撮影）で並べたもの。
  画面に出しているのは A（`public/icons/auth-mark-a.svg`）。B・C に替える場合は `public/account-page.html` と
  `public/app/compare/compare-page.js` の `auth-mark-a.svg` を1か所ずつ書き換える。
- `account-pc.png` / `account-email-pc.png` / `account-sp.png`：/account の未ログイン画面（PC 1280px・スマホ 390px）。
- `gate-pc.png` / `gate-sp.png`：/prep のログイン案内画面。

マーク確定後は、使わない候補の SVG とこのフォルダを消してよい。
