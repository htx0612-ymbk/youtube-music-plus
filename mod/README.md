# YouTube Music Plus 0.1.1

第三方 Folium 2 桌面音源测试版，基于 Folia 0.8.4 内置 YTM，非官方发行。修改者 htx0612-ymbk，AI 辅助开发，2026-12-19，2026-12-20 补充许可与反馈信息。按上游 GNU AGPL v3 授权，见 LICENSE。

## 安装和验证

1. 在桌面版的「设置 → 模组」开启模组系统和社区模组，选择从 ZIP 安装，选择本压缩包。请先检查源码。此包未经签名，主进程入口和内置版本一样会调用系统浏览器登录。
2. 启用 YouTube Music Plus。在音源列表选择 YT Music Plus，按提示独立登录。原 YT Music 可继续使用。两者的账户、登录目录和网络分区分别管理。卸载前可在 Plus 中退出并清除模组数据。
3. 观察推荐中的个性化合辑、歌单，打开合辑检查曲目。在探索中打开平台返回的专辑，检查曲目。具体内容因账号、地区而异。原生推荐墙在 0.8.4 按歌单打开推荐集合，因此专辑仅通过探索提供。专辑收藏为空时保持为空。
4. 切回内置音源检查状态。遇到问题可禁用 Plus，记录宿主版本和现象即可，请勿公开登录凭据。

## 数据与网络

登录、搜索、推荐、播放和资料库功能会访问 Google、YouTube 及其媒体服务。通过独立的浏览器目录登录，使用宿主提供的加密服务保存本地登录会话。播放时沿用内置 YTM 的方案，在隔离页面执行 YouTube 播放器和 Google BotGuard 脚本。未增加向模组维护者上传数据的服务。

[源码仓库](https://github.com/htx0612-ymbk/youtube-music-plus) · [问题反馈](https://github.com/htx0612-ymbk/youtube-music-plus/issues) · [第三方许可](THIRD-PARTY-NOTICES.txt)

## 代码与范围

- mod.json 声明独立的 youtube-music-plus，音源局部 ID 为 plus，不接管内置 ytm。使用宿主提供的独立数据目录和 api.seal，不复制旧登录态。
- index.cjs 和 client.mjs 为可直接阅读、修改和运行的入口源码。推荐分页与探索游标独立，动态合辑优先用已登录会话读取，保留宿主的探索分组及本机历史。没有宿主补丁，不更改 Bravais、library core 或内置音源。
- source/changes.patch 是相对于 Windows 0.8.4 原版 resources/builtin-mods/ytm 两个入口的差异。source/upstream.md 为原项目设计记录，描述上游内置版本。vendor 文件原样来自 0.8.4。上游构建和依赖见 [Folia 源码](https://github.com/chthollyphile/folia-major/tree/72aba91dc2cb727eead2769a7adc7b8bb4021517/sources/ytm)。
- 解压后用 Node.js 24 执行 node source/verify.mjs 做离线模拟测试。重新打包时将 mod.json 和其余文件放在 ZIP 根目录，勿打包任何运行数据。
- 独立版本尚未使用真实账号联机测试。只针对桌面版，非安卓安装包。

