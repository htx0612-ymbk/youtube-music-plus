# YouTube Music Plus

适用于 **Folia 桌面版** 的第三方音源。基于 Folia 0.8.4 内置的 YouTube Music 音源修改，保留内置音源，两个入口可以并用。

[下载安装包](https://github.com/htx0612-ymbk/youtube-music-plus/releases/download/v0.1.1/youtube-music-plus-0.1.1.zip) · [版本记录](https://github.com/htx0612-ymbk/youtube-music-plus/releases) · [反馈问题](https://github.com/htx0612-ymbk/youtube-music-plus/issues)

## 安装

1. 在 Folia 桌面版打开「设置 → 模组」，启用模组系统及社区模组。
2. 下载 Release 附件 **youtube-music-plus-0.1.1.zip**，直接从 ZIP 安装。GitHub 自动生成的 Source code 压缩包用于查看仓库源码，不能直接装入 Folia。
3. 查看未签名模组的权限提示，确认信任后启用。在资料库选择 **YT Music Plus**，按提示在新开的浏览器窗口登录。需要可使用 YouTube Music 的账号和受支持的浏览器，例如 Chrome 或 Edge。
4. 想恢复原来的使用方式，切回内置 YT Music 即可。移除 Plus 前可在 Plus 中退出登录，在模组设置中清除其本地数据。

## 和内置音源有什么区别

- **推荐**会从已登录账号的首页继续读取后续栏目，去重后展示歌单和个性化合辑。打开动态合辑时优先向当前账号请求队列。是否有「我的超级合辑」取决于账号实际返回的内容。
- **探索**保留 Folia 的栏目布局和本机听歌记录。推荐专辑从这里打开，避免在 0.8.4 的推荐墙上被当成歌单。专辑收藏为空时仍显示为空。
- 使用独立音源标识 `folium.youtube-music-plus.plus`、登录目录和网络分区。无需替换 Folia 安装文件。与[最初的桌面实验版](https://github.com/chthollyphile/folia-major/issues/1510)相比，独立包不包含任何 Bravais 或 library core 界面修改。

## 验证范围

以 Windows 桌面版 Folia 0.8.4 为基准。已用该版本的安装器和音源归属逻辑在隔离目录验证 ZIP 安装及两个 ID 共存，12 项模拟响应测试通过。**独立包还没有用真实账号联机验证**，原帖的整包截图不代表独立包的界面。Google 服务有变动时，登录、推荐或播放可能受到影响。

## 账号、网络和脚本

本音源有主进程代码，未经 Folium 签名。启用前可以直接审阅 [主进程入口](mod/index.cjs) 和 [渲染端入口](mod/client.mjs)。

- 本音源使用单独的浏览器目录完成 Google 登录，读取该会话以访问 YouTube Music。可持久化的登录会话通过宿主 `api.seal` 加密后保存在本机的模组数据目录。不会读取内置 YTM 的登录存储。
- 搜索、推荐、播放和资料库操作需要请求 Google、YouTube 及其媒体服务。收藏、修改歌单等操作会影响所登录的真实账号。两个音源若登录同一账号，云端资料库仍然共享。
- 沿用上游的播放实现，播放时会获取 YouTube 播放器和 Google BotGuard 脚本，并在隔离的隐藏页面中执行。模组未添加面向维护者的遥测或账号上传服务。
- 请在本仓库 Issues 中注明宿主版本、系统、模组版本、出现问题的页面和复现步骤。请勿上传 Cookie、登录目录、令牌或未经脱敏的日志。

## 源码和打包

`mod/` 是安装包的全部内容。[入口差异](mod/source/changes.patch) 以原版 Windows 0.8.4 的两个入口为基准。使用 Node.js 24 运行离线测试，使用 Python 3.12 标准库生成 ZIP，无需下载依赖。

```sh
node mod/source/verify.mjs
python pack.py
```

v0.1.1 安装包 SHA-256 为 `60c753452fb4325e479837a519435ab59165647ccc79b5d4c8034344a6c02643`。不同 zlib 版本可能产生不同压缩结果。

## 来源和许可

基于 [Folia 0.8.4 的 YTM 音源](https://github.com/chthollyphile/folia-major/tree/72aba91dc2cb727eead2769a7adc7b8bb4021517/sources/ytm)，感谢 Folia 项目及贡献者。2026-12-19 由 htx0612-ymbk 在 AI 辅助下修改。遵循 [GNU AGPL v3](LICENSE)。本项目为社区作品，与 Folia、Google 及 YouTube 官方无隶属关系。

[上游说明](mod/source/upstream.md) 记录的是内置版本。随附的 vendor 文件来自原版，直接依赖包括 [youtubei.js 18.1.0](https://github.com/LuanRT/YouTube.js)、[googlevideo 4.1.1](https://github.com/LuanRT/googlevideo) 和 [bgutils-js 4.0.3](https://github.com/LuanRT/BgUtils)，各自保留[原许可](mod/THIRD-PARTY-NOTICES.txt)。参见[上游依赖清单](https://github.com/chthollyphile/folia-major/blob/72aba91dc2cb727eead2769a7adc7b8bb4021517/sources/ytm/package.json)和[构建说明](https://github.com/chthollyphile/folia-major/blob/72aba91dc2cb727eead2769a7adc7b8bb4021517/dev/sources/README.md)。
