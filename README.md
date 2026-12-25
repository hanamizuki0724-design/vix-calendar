# VIXカレンダー

IG証券の期限ありVIX CFDを利用するときに、CboeのVIX先物満期、米国株のFear & Greed、VIX終値、経済指標を日本時間で確認するためのWebページです。LINE通知は初期状態でオフです。

## 手元で開く

Node.js 26 LTS と pnpm 11.25.0 を用意します。Node.js 24 LTSでも動作を確認しています。ZIPを展開し、`package.json` のあるフォルダーで次を実行します。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

表示されたアドレスをブラウザーで開きます。初期データには依頼時に提示された経済指標の日程と、確認した時点のCNN Fear & Greedを収録しています。値のない項目は未取得と表示します。

- カレンダーの日付を押すと、指標の時刻・解説とメモ欄が開きます。「前の月」「次の月」で移動できます。
- 日本時間の満月の日に🌕、新月の日に🌑を日付の枠の右下に表示します。日付を押すと時刻の目安が見られます。同梱した Astronomy Engine 2.1.19（MIT）で表示月ごとに計算します。計算値は公表時刻と数分ずれることがあります。[国立天文台の朔弦望（2027年）](https://eco.mtk.nao.ac.jp/koyomi/yoko/2027/rekiyou273.html)・[Astronomy Engine](https://github.com/cosinekitty/astronomy)
- 水星逆行の日には紫の下線が付きます。日付を押すと始まりと終わりの目安を日本時間で確認できます。地球から見た水星の黄経が減少する期間を Astronomy Engine で計算し、期間の初日と最終日も表示に含めます。[水星の天文暦（UT）](https://www.astro.com/swisseph/ae/mercury2000.pdf)
- メモはまずそのブラウザーに保存されます。Googleの同期は任意です。「メモを書き出す」で保存済みのメモをJSONにできます。別のブラウザーに移すときは「メモを読み込む」を使います。
- 「自分で期限を管理」から日付を追加・削除できます。ブラウザーの保存データを消すと、メモと登録した期限も消えます。
- 正確な最終取引日時は、IGの取引画面の清算情報で確認してください。IGの清算条件はIG証券の銘柄詳細に記載されています。[IG証券のバラエティ（VIX他）銘柄詳細](https://www.ig.com/jp/help-and-support/articles/838628-バラエティ-vix他-銘柄詳細情報)

## スマホで開く

同じ家庭内ネットワークにつないだスマホで見るには、PCで `pnpm build` のあと、`pnpm exec vite preview --host <PCのプライベートIPv4アドレス> --port 48128 --strictPort` を実行します。スマホのブラウザーで `http://<PCのプライベートIPv4アドレス>:48128/` を開きます。PCとプレビューを起動している間に使えます。メモの保存先はブラウザーとアドレスごとに分かれます。移す場合は書き出しと読み込みを使います。

外出先からも見るには、GitHub Pagesで公開してスマホで公開URLを開きます。

## GitHub Pagesで使う

1. 自分のGitHubリポジトリのルートに、展開したフォルダーの中身を置きます。`.github` も含めてコミットします。
2. **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選びます。初回のワークフローが失敗した場合は、この設定を済ませてから再実行します。
3. **Actions → VIXカレンダー** の成功後、デプロイジョブに表示されたURLを開きます。一般的なプロジェクトでは `https://ユーザー名.github.io/リポジトリ名/` です。ユーザーサイトではルートを使用します。独自ドメインなどで必要なら、ビルド時の `PAGES_BASE` で上書きできます。
4. **Run workflow** の初回は `all` を選び、ログと更新後の画面を確認します。通知オフであれば、送信予定の文面をログで確認できます。

定期実行にはデフォルトブランチ上のワークフローを使います。通常のコード更新による公開、定期処理、手動実行を同じワークフローで直列化します。データ更新のコミット後、同じ実行の中でビルドと公開を行います。GitHub Actionsのトークンを使ったコミットに別の `push` 実行が続かない仕様に対応しています。[GitHub Pagesのカスタムワークフロー](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)・[GitHub Actionsのトリガー](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)

| 日本時間 | UTCのcron | 対象 |
| --- | --- | --- |
| 平日 06:47 | `47 21 * * 0-4` | VIX終値、Fear & Greed、朝のまとめ、VIX警告 |
| 月曜 05:43 | `43 20 * * 0` | 経済指標を93日先まで確認 |
| 毎時23分 | `23 * * * *` | 発言RSSの新着確認 |

実行時刻はGitHubの混雑などで遅れる場合があります。更新先が失敗した場合は、保存済みの日程や数値と画面の確認表示を参照してください。GitHubの設定で自動コミットがブランチ保護により拒否される場合は、運用するリポジトリで書き込み方法を決めてください。データを保存できなかった実行では、LINE送信に進みません。

## PCとスマホでメモを同期する

同期を有効にすると、公開サイトの閲覧とメモの共有範囲を別々に設定できます。メモの変更は、ログインしたGoogleアカウントのDriveにあるアプリ専用領域へ送ります。公開サイトのファイルやGitHubには入りません。接続中は保存時・再接続時・30秒ごとに同期を試みます。タブを閉じたり、Googleの接続期限が切れたりしたときは、「Googleでメモを同期」から再接続してください。

1. Google Cloudでプロジェクトを選択し、Google Drive APIを有効にします。Google Auth Platformで同意画面を設定し、Externalのテスト運用の場合は、自分のGoogleアカウントだけをテストユーザーに追加します。
2. OAuthクライアントを「ウェブ アプリケーション」で作成し、「承認済みのJavaScript生成元」に公開URLのオリジンを登録します。たとえば公開URLが `https://example.github.io/vix-calendar/` なら `https://example.github.io` です。APIのスコープは `https://www.googleapis.com/auth/drive.appdata` を使います。
3. 公開できるOAuthクライアントIDだけを `public/data/memo-sync.json` の `googleClientId` に設定して再公開します。クライアントシークレットや認証トークンをGitHubに置かないでください。
4. PCとスマホでカレンダーの「Googleでメモを同期」を押し、両方で同じGoogleアカウントを選びます。既存のローカルメモの移行が必要な場合は、古いページで書き出して、新しい公開URLで読み込んでください。

同じ日のメモを別端末で編集した場合は、新しい変更時刻を優先します。削除も同期されます。既存のメモのコピーはブラウザーに残るため、共用端末ではブラウザーの利用者プロファイルを分けてください。同期トークンはページを開いている間だけメモリに保持します。[Google OAuth設定ガイド](https://developers.google.com/workspace/drive/api/quickstart/js)・[Driveのアプリ専用領域](https://developers.google.com/workspace/drive/api/guides/appdata)

## LINEを使う場合

通知はLINE公式アカウントのMessaging APIのプッシュ機能を使います。次の設定は任意です。

| GitHubの設定先 | 名前 | 入れるもの |
| --- | --- | --- |
| Actions Variables | `LINE_ENABLED` | 送る場合は `true` |
| Actions Secrets | `LINE_CHANNEL_ACCESS_TOKEN` | LINEのチャネルアクセストークン |
| Actions Secrets | `LINE_USER_ID` | 送信先のユーザーID |
| Actions Secrets | `OPENAI_API_KEY` | 要約を使う場合のAPIキー |
| Actions Variables | `OPENAI_MODEL` | 要約を使う場合の利用可能なモデル名 |

朝のまとめは日本時間の日付ごとに1通です。警告の上限・下限は `config/notifications.json` の `upper` と `lower` で変更できます。初期値は25と15です。終値だけを使うため、取引時間中の急変は検知できません。VIXの終値は指数の値です。

当月の予約が180通に達すると朝のまとめだけを予約し、200通で停止します。タイムアウトなど受付が不明な場合は同じリトライキーで再試行します。重複を避けるため、23時間を過ぎたものと日本時間で月をまたいだものは再送しません。LINE APIの受付結果を記録します。LINE公式アカウントでこの仕組み以外から送った通数はLINEの管理画面で確認してください。[LINEのプッシュAPIとリトライキー](https://developers.line.biz/ja/docs/messaging-api/retrying-api-request/)

要約は両方のOpenAI設定があり、送信可能な新着があるときだけ試みます。取得できた記事本文またはRSSの抜粋を使い、日本語3行以内に制限します。要約を取得できなければ、題名と原文リンクを表示します。リンク付きの一覧には発言者とRSSに記載された日時も表示します。初回取得時は既存の発言を通知せず、以後の新着をまとめます。[OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)

## テスト

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
```

対応するEdgeがあるWindows環境では、PowerShellで `$env:PW_CHANNEL='msedge'` を指定して画面テストを実行できます。テストは固定日時と `tests/fixtures` の見本データを使います。LINE・OpenAIのテストは模擬応答です。本番用ファイルは `dist` に生成されます。ローカルでポート4173を使用中なら、PowerShellで `$env:PW_PORT='48123'` のように別のポートを指定できます。

## 取得先の確認状況

- Cboe VIX終値は `robots.txt` がHTTP 403を返したため、この実行環境では取得を見送りました。代替のFREDではCSVの取得と終値の抽出を確認しました。[Cboe CSV](https://cdn-api.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv)・[FRED VIXCLS](https://fred.stlouisfed.org/series/VIXCLS)
- Fear & Greed は GitHub Actions が毎時23分に確認します。CNNの配信先から取得できない場合は、Financial Contextの公開ページに掲載されたCNNの値と時刻を使用します。両方から取得できない場合は保存済みの値と時刻を表示します。カレンダーは開いたとき、表示に戻ったとき、表示中は15分ごとに公開データを確認します。[CNNの公開画面](https://www.cnn.com/markets/fear-and-greed)・[Financial Contextの掲載ページ](https://fcontext.com/en/fear-and-greed)
- BLS、BEA、FRB、日本銀行、米国勢調査局では、この実行環境で取得したデータを使い、日程の抽出を確認しました。BLSの確認時点のフィードには2027年分がありませんでした。BEAは年をまたぐときに翌年の日程も確認します。[BLS](https://www.bls.gov/schedule/news_release/bls.ics)・[BEA](https://www.bea.gov/news/schedule)・[FRB](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm)・[日本銀行](https://www.boj.or.jp/mopo/mpmsche_minu/index.htm)・[米国勢調査局](https://www.census.gov/economic-indicators/calendar-listview.html)
- ISMの自動取得はこの実行環境でログイン画面へ転送されたため見送りました。見本で抽出を検証し、取得失敗時には予定を保持して確認が必要と表示します。[ISM発表日程](https://www.ismworld.org/supply-management-news-and-reports/reports/rob-report-calendar)
- FRBと日本銀行の発言RSSは、取得と対象の抽出を確認しました。LINEとOpenAIの本番接続、GitHub上のスケジュール実行と公開は、アカウントの設定後に確認できます。[FRBのRSS](https://www.federalreserve.gov/feeds/speeches.xml)・[日本銀行のRSS](https://www.boj.or.jp/rss/whatsnew.xml)

## 判断したこと

- Cboe満期日は日本時間のカレンダー上で当日を含めます。2027年1月から8月の公表日を優先し、計算した日付には「計算による予定日」と表示します。計算には定例の米国市場休場日を使います。臨時休場は公式情報を確認してください。自分で登録した期限は直近2限月の計算と別に表示します。[Cboeの満期規則](https://www.cboe.com/tradable_products/vix/vix_futures/specifications)・[2027年5月限の公表資料](https://cdn.cboe.com/resources/product_update/2026/CFE-Futures-Contract-Expirations-for-Current-Products-to-be-Added-in-August-2026.pdf)
- 初期予定と同じ日付・時刻の指標は、説明に役立つ初期の名称を残します。取得先が期間内の指標の種類をまだ公表していないときは、保存済みの予定を保持します。FOMC議事要旨の日付は、公開情報または提示された初期データから使います。日銀の結果で時刻が未定のものは「昼ごろ」と表示します。
- 取得時刻、取得先、成功・失敗を記録します。外部アクセスはタイムアウト、最大3回の再試行、アクセス間隔、robots.txtを確認する処理を通します。アクセス拒否や認証への転送は取得失敗として扱います。発言の取得履歴と通知予約はサイトの公開フォルダーの外にあります。取得履歴だけが変わった場合は再公開を省きます。
- Fear & Greed の区分は、画面に表示する四捨五入後の値に合わせます。「前回差」は最後に取得できた別時点の値との差です。
- メモの書きかけは日付を移動してもページを開いている間は残ります。再読み込みや書き出しの対象にするには保存してください。同じ日のメモの上書き確認は保存済みの内容に対して行い、編集中の入力はそのまま表示します。
- 通知の予約を先にコミットしてから送信し、結果を別に保存します。通信結果が不明な予約も当月の枠に数えます。URLを含む要人発言がLINEの文字数制限に収まらないときは、収まる件数を掲載し、残りの件数を記載します。
- 添付の末尾は完成条件の「外部サービス」で途切れていたため、読み取れた仕様を実装・検証の対象としました。

## 利用者が行う作業

GitHubリポジトリへの登録、Pagesの有効化、公開後の動作確認を行います。通知を希望する場合だけ、LINE公式アカウントで利用できる値をGitHubのSecretsに登録し、送信先と月間通数を確認して `LINE_ENABLED` を有効にします。要約を希望する場合は、利用するOpenAIのモデルと料金を確認して設定します。

### 開き直したときの自動同期

Firebaseの無料Sparkプランで、標準のFirestoreデータベース1個とメールリンク認証を使います。有料のBlazeプラン、請求先、Analyticsは不要です。

1. Firebase ConsoleでSparkのプロジェクトを選択し、ウェブアプリを追加します。Authenticationでメール認証とメールリンク認証を有効にし、「承認済みドメイン」にGitHub Pagesのホスト名を追加します。
2. Firestoreを作成します。標準のデータベースを使い、最初は本番モードで全アクセスを拒否します。
3. `firestore.rules` の `REPLACE_WITH_OWNER_GOOGLE_EMAIL` を所有者のGoogleメールアドレスで置き換え、Firestoreの「ルール」から公開します。メールアドレスを含むルールはGitHubへコミットしません。所有者以外のアクセスは拒否されます。
4. GitHub Actionsのリポジトリ変数 `FIREBASE_MEMO_WEB_CONFIG` に、ウェブ設定の `apiKey`、`authDomain`、`projectId`、`appId` を含むJSONオブジェクトを登録して公開します。設定は公開用ファイルの生成時に反映されます。公開用のウェブ設定だけを使います。設定が揃うまでは既存のDrive方式で動作します。
5. 移行前にPCのDrive同期を完了し、念のため「メモを書き出す」で控えを取ります。新方式で同じPCを最初に接続するとブラウザーに保存済みのメモと削除が取り込まれます。その後スマホでも初回だけ同じメールアドレスで認証します。各端末で「メールでメモを同期」を押し、届いたリンクをその端末の普段使うブラウザーで開きます。無料プランのログイン用リンクは1日5通までです。

初回認証のあとは、同じブラウザーでページを開き直しても自動で接続します。同期を停止した場合、ブラウザーの保存データを消した場合、またはログインが無効になった場合は再接続が必要です。[Firebaseのログイン保持](https://firebase.google.com/docs/auth/web/auth-state-persistence)・[Firestoreの無料枠](https://firebase.google.com/docs/firestore/quotas)
