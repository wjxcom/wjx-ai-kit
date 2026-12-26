# 导出答卷

## 按问卷下载 CSV 压缩包

仅查看单题各选项的人数和比例时，运行 `wjx agent survey report get 12345 --kind statistics --topic 1`，将 `1` 换成题号。整卷分析至少需要 5 份有效答卷。准备操作可能在后台生成数据文件，请先征得用户同意，获取文件链接还需 `response:export` 权限。

```bash
wjx agent survey analysis prepare 12345
wjx agent survey analysis get 12345 --download-dir ./downloads
```

准备操作会立即返回。若状态为 `preparing`，按回包指定的间隔使用 `analysis get 12345 --task-id <任务编号>` 查询，到 `ready` 后再下载。需要 `response:export` 权限。若显式设置 `--include`，请包含 `files`。

不指定 `--download-dir` 时只返回远端链接，不会写本地文件。指定目录后，CLI 支持 `downdoc.wjx.cn` 上带有效签名的问卷星 CSV 压缩包，单个文件上限 512 MB。文本版及可用的编码版分别保存，绝对路径见 `analysis_files.paths`。文件已存在时不会覆盖。`analysis_files.status` 为 `saved` 才表示下载完成。网页深度研究是单独入口，与本地下载状态无关。

## OpenAPI 导出文件

以下导出与单份查询命令需要企业版主账号的 ApiKey。使用个人令牌时，可按上文导出整卷数据，注意区分整卷导出和单份查询。

```bash
wjx response download --vid 12345 --suffix 0
```

`--suffix`：`0` CSV、`1` SAV、`2` Word。服务端返回异步任务时，命令会按实现支持的方式处理 `taskid`；不要把旧文档中的 `--format` 或 `--response_id` 当作参数。

## 查询单份答卷

```bash
wjx response query --vid 12345 --jid 67890
```

答卷 ID 参数是 `--jid`。导出后再使用 `wjx analytics decode --submitdata <字符串>` 检查编码，或在 SDK 中调用 `decodeResponses`。

## 数据处理建议

- API Key、答卷文件和日志都按敏感数据处理。
- 大文件优先保存到受控目录，再交给分析程序。
- 需要持续同步时使用 Webhook；格式和解密见 [认证与安全](../concepts/authentication.md)。
