# VF-2 Simulator

[English](README.md) · **日本語** · [简体中文](README.zh-CN.md)

**[ブラウザでシミュレーターを開く](https://haasvf2-web.vercel.app/)**　·　[操作ガイド](docs/operation.md)

Haas VF-2 を題材にした、ブラウザで動く 3 軸マシニングセンタの操作シミュレーターです。Three.js で機械とワークを描画し、操作盤のキー、ジョグハンドル、NC プログラムを同じ仮想 CNC に接続しています。LCD の実行行、座標、主軸、テーブル、工具交換、加工面が連動します。

![起動時の VF-2 と操作盤](docs/simulator.png)

**学習・可視化用の独立した実装です。** Haas の公式ソフトや実機ファームウェアは含みません。対応する NC 指令と干渉判定には制限があります。実機の運転、加工条件や安全性の確認には使用できません。サンプルはこのシミュレーターの仮想段取り専用です。

## まず 1 個削る

配布用の `VF-2-Simulator.html` があれば、WebGL 2 対応のブラウザでそのファイルを開きます。サーバーや外部への通信は不要です。ソースから起動する場合は下の「開発」へ進んでください。

1. 初期状態は電源オン・原点復帰済みです。左下の緑の **▶** または操作盤の **CYCLE START** を押すと、`O01001.nc` の加工が始まります。
2. 刃先に視点が移ります。**FEED HOLD** で送りを止め、主軸の回転や実行行を確認できます。もう一度 **CYCLE START** を押すと再開します。右上の倍率で再生速度を変更できます。
3. ポケットを削った後、T01 から T02 に交換して四隅に穴をあけます。完了したら **上面 → 定規** でポケット底と未加工面を順に選ぶと、高低差が 5.00 mm と表示されます。
4. 新しい素材で試すときは、3D 画面の **段取り** で X・Y・Z 寸法と材質を選び、**バイスを開く → 交換して固定** を押します。同じ寸法の新品に交換する場合は、入力を変えずに進めます。

交換しても **G54〜G59 と工具補正は保持されます**。厚さを変えたら「段取り」に表示される上面中心の Z を確認してください。原点の変更は操作盤の **OFFSET** で行います。[ワーク交換の手順と計算例](docs/operation.md#ワークを交換する)

![ポケット底と未加工面の測定](docs/measurement.png)

## 操作早見表

| 操作 | 使い方 |
| --- | --- |
| 視点 | 全体・機内・加工部・上面から選択。ドラッグで回転、右ドラッグで移動、ホイールやピンチでズーム |
| ワーク交換 | 3D 画面の **段取り** で寸法・材質とバイスを操作。**バイスを閉じる** だけなら切削結果を保持 |
| 操作盤を拡大 | LCD 右上の拡大ボタン、または 3D ビュー右上のキーボード。機械に付いた画面やキー部分をクリックしても開きます |
| プログラム | 左下のファイル名で選択、作成、読み込み。鉛筆で編集。対応する NC テキストをドロップしても開けます |
| 手動操作 | **HANDLE JOG** → 軸と目盛りを選択 → ハンドルをドラッグ。**MDI** では指令を入力して **ENTER** で行を追加 |
| 座標・補正 | **POSITION** で座標を切り替え。**OFFSET** で工具補正とワーク補正を切り替え、セルを選択して数値と **ENTER** で登録 |
| 経路確認 | **GRAPHICS → CYCLE START** で仮想軸を動かさず LCD 上で確認。3D の経路表示は **F3** |
| 一時停止・中止 | **Space** で送り停止、**Ctrl / ⌘ + Enter** で開始・再開、**Esc** で中止またはダイアログを閉じる |
| 非常停止 | 赤い **EMERGENCY STOP** または **Shift + Esc**。仮想ボタンを再度押して解除し、**RESET** で復帰 |

[操作手順・対応指令・制限](docs/operation.md) に、電源投入から原点復帰、補正の設定、MDI、アラームからの復帰までをまとめています。画面右上の **操作ガイド** も利用できます。

## サンプル

| ファイル | 観察できる動き |
| --- | --- |
| [O01001](examples/O01001.nc) | T01 のポケット加工、M01、工具交換、T02 の G81 による 4 穴 |
| [O01002](examples/O01002.nc) | G83 のステップ送りで円周上の 8 穴を加工 |
| [O01003](examples/O01003.nc) | Z を下げながらのヘリカル補間と同心円の溝 |
| [O01004](examples/O01004.nc) | G42 D03 で直線と円弧からなる輪郭を補正。T03 の径摩耗値を変更して経路を比較できます |

## 開発

Node.js 22.14 以上、npm と WebGL 2 対応ブラウザを使います。

```sh
npm ci
npm run dev
```

端末に表示されたローカル URL を開きます。3D 描画が遅い場合はブラウザのハードウェアアクセラレーションを確認してください。

| コマンド | 出力・用途 |
| --- | --- |
| `npm run build` | TypeScript の型チェックと静的配信用の `dist/` |
| `npm run preview` | ビルド済みの `dist/` をローカル配信 |
| `npm run standalone` | コード、フォント、サンプル、ライセンス表記を内蔵した `release/VF-2-Simulator.html` |
| `npm test` | CNC、操作盤、補正、材料除去の単体テスト |
| `npm run format:check` | コードの整形チェック |

ブラウザテストでは Playwright の Chromium で配信版とオフライン版を実際に操作します。下の順で実行すると、各画面の画像が `test-results/` に残ります。

```sh
npx playwright install chromium
npm run build
npm run test:browser
npm run standalone
npm run test:standalone
```

### Vercel への再デプロイ

[vercel.json](vercel.json) で Vite のビルドと配信先の `dist/` を指定しています。[.vercelignore](.vercelignore) でビルドに使用するファイルだけを送信します。

Vercel CLI でログインし、この作業ディレクトリを対象のプロジェクトにリンクしてから実行します。新しくクローンした場合は `vercel link` で既存のプロジェクトを選択してください。

```sh
vercel deploy --prod --dry
vercel deploy --prod
```

## 構成と参照資料

[共有資料](https://chatgpt.com/share/6b21fdee-a1dc-83e8-bd0a-c88eb78b26ff) にある制御装置と機械本体を分ける構成を採用しました。3D モデル、パネル、画面はコードで生成しています。

- [src/cnc](src/cnc) に座標変換、指令の解析、経路計画、工具径補正、運転状態、材料除去があります。描画なしでテストできます。
- [src/panel](src/panel) にキー配列、ハンドル入力、モード、プログラム管理、LCD 表示があります。[Haas の操作盤](https://www.haascnc.com/service/online-operator-s-manuals/mill-operator-s-manual/mill---control-pendant.html) と [画面の説明](https://www.haascnc.com/service/online-operator-s-manuals/mill-operator-s-manual/mill---control-display.html) を参照しました。
- [src/scene](src/scene) に機械外装、主軸、工具、工具交換装置、バイス、ワーク、カメラがあります。[VF-2 の仕様](https://www.haas.co.uk/machines/vf-2/) と [機械配置図](https://pub-aem.haascnc.com/content/dam/haascnc/pdp_feed/mld/vf-2_mld__1_2023.pdf) を形状と寸法の参考にしました。
- [src/ui](src/ui) に日本語の操作ガイド、ファイル編集、シミュレーターの設定、ショートカット、合成音があります。

Haas、VF-2 および関連する標章は機種を識別するために使用しています。依存ライブラリとフォントのライセンスは [third-party.txt](public/third-party.txt) に収録しています。
