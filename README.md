# machupita

PDFをレイアウトを維持したまま翻訳するCLIアプリ。
任意のLLMプロバイダに接続することで、ある程度いい感じに翻訳してくれます。

動作にはbunが必要です。

AIにコーディングを丸投げし作成されました。

クローンしてから
```
bun install
bun install -g .
```
でインストールできます。

```
machupita
```
で設定したり色々

```
machupita 翻訳したいPDFのパス
```
で翻訳できます。

そのほかのコマンド:
- `bun run setup:fonts` 埋め込みフォントの取得
- `bun test` テスト
- `bun run check` 型チェック
