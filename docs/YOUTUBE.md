# YouTube 与 YouTube Music v5

在「设置 → 插件市场」安装并启用「YouTube 与 YouTube Music」，或导入 `youtube.lvplugin`。朋友可以通过网页搜索和提交链接，由主机接手。使用随唱客户端时也能在自己设备安装插件、制作后发送成品。停用扩展后不再接收这一来源的新请求，保存到曲库的本地作品可以继续播放。

**升级到 v5** 时，请先更新随唱主机，再从插件市场更新扩展，或在应用中导入新版 `youtube.lvplugin`。主机更新不会自动替换独立插件。替换插件会清除专用网页登录，若只需导入公开内容，可以跳过登录。

## 选择是否登录

搜索、分享链接、公开歌单和制作默认先匿名访问。公开页面能提供所选条目时，即使 Google 授权已过期，仍可使用公开资料。根据需要单独开启以下两项，任何一项都不要求先开启另一项。

| 需要的功能 | 选择 |
| --- | --- |
| 查看「我的歌单」或读取自己有权访问的非公开歌单 | Google 只读授权 |
| 制作时 YouTube 明确要求普通登录 | 在支持的主机上打开 YouTube 专用网页登录，确认是否允许本机 yt-dlp 使用该会话 |
| 只用公开内容 | 两项都可跳过 |

## 专用网页登录

Android 和 Windows 的兼容主机提供单独入口。请在随唱打开的专用页面完成 YouTube 登录，确认允许把这个页面的 YouTube Cookie 交给本机的 yt-dlp 用于解析所选内容。拒绝授权后仍可匿名使用。iOS 本版支持匿名访问和按配置启用的 Google 只读授权。

主机单独加密保存该会话。插件脚本、其他扩展和包厢网页访客均无法获取 Cookie。主机不会读取系统账号或外部浏览器会话。可单独退出专用网页登录，卸载或替换插件也会清除专用会话。Google 只读授权可以独立退出。

网页登录是否成功取决于系统组件、网络和站点是否允许当前登录环境。若站点拒绝登录或要求额外验证，请改用有权使用的本地文件。

## Google 只读授权与我的歌单

要从自己的列表选歌时，使用支持 Google 授权的新版主机完成以下步骤。

1. 打开「YouTube 与 YouTube Music」的账号入口，选择「使用 Google 登录」或「Google 授权」。在 Google 授权界面选择拥有歌单的账号，允许查看 YouTube 账号。
2. 打开「我的歌单」。每个列表会显示名称，以及平台提供的数量与可见性。点歌单默认导入歌曲，点「按视频导入」则保留视频。在选择页勾选需要的条目。
3. 更新歌单后点击刷新。退出账号可在主机上结束这次授权的使用。已导入的本地作品将保留。

**只读授权可以读取歌单和曲目资料，不提供额外播放或下载权限。** Google 令牌由宿主保管，插件只能获取登录状态和请求的资料。网页访客只能使用公开搜索和链接，不会得到主机的个人歌单或 Google 授权。主机主动加入曲库、队列的内容仍按包厢共享设置显示。

「我的歌单」按当前账号拥有的 YouTube 播放列表读取，含接口允许访问的私人歌单。其他人创建、自己仅收藏的歌单可能不会列出，可粘贴可访问的分享链接。YouTube Music 个人上传库、历史记录和动态电台不在此接口范围内。

## 选视频或歌曲

| 输入 | 导入方式 |
| --- | --- |
| YouTube 的 `watch?v=…`、`youtu.be/…`、`shorts/…`、嵌入链接或已经发布的直播回放 | 视频。可单独点播，也可以作为另一首歌的画面 |
| YouTube Music 的 `music.youtube.com/watch?v=…` | 歌曲。读取标题、作者、封面和可用的完整音轨 |
| `youtube.com/playlist?list=…` 或 `music.youtube.com/playlist?list=…` | 按来源列出视频或歌曲。含 `v` 的歌单链接优先选中分享的那一项 |
| 选择此扩展后搜索 `Big Buck Bunny` | 从 YouTube 公开搜索结果中选择视频 |
| 搜索 `音乐：歌名`、`歌曲：歌名` 或 `music:歌名` | 从同一份公开视频索引查找候选项，选择后尝试读取音轨。此方式不查询个人音乐库 |

搜索每次最多展示 15 项。个人列表每页 50 张，单次最多 1000 张。每张歌单单次最多读取 500 项，按原顺序保留同一视频编号的第一项。若列表只显示一部分，请复制目标曲目的单独链接。动态混播、稍后观看和喜欢的列表仅处理明确选中的一首，无法展开私人队列。分享中的起始时间不裁剪媒体。

## 能否制作

作品可以公开查看时，平台仍可能限制取得完整文件。**单首链接会在选择页提示已知限制**。搜索与歌单先列出当前可见的结果，选中制作时才请求该条目的播放资料。因链接会过期，制作时使用当次返回的媒体地址。

- 新版兼容主机选择本机能处理的最高清晰度，最高 3840 × 2160，竖屏可到 2160 × 3840。成片分辨率受可用音画轨、设备编解码能力和处理设置影响。旧主机仍沿用 H.264 与 AAC、最高 1080p 的选择方式。
- 合流视频直接使用 H.264/AAC MP4。分轨优先选 AAC，按主机能力也可选 8 位 SDR 的 VP9、AV1 画面及单声道或双声道 Opus 音频。需要转码时制作耗时会增加。独立歌曲仍需 AAC/M4A 音轨。
- 正在直播或尚未首播时，请等完整回放发布。只有明确要求普通登录的 `LOGIN_REQUIRED` 才可请求使用专用网页登录。身份核实、验证码、年龄、地域、私人、会员或付费限制，以及预览和受保护的内容均会停止解析。
- 遇到 HTTP 429，主机会暂停该扩展的后续元数据请求。请等提示倒计时结束，避免重复提交。其他扩展和本地播放不依赖它。
- 启用歌词后，扩展只读取当前条目公开提供的人工字幕，优先选择与原声语言一致的轨道。保留原文、已有起止点和 JSON3 提供的完整词级时间，单行、同一时刻及无轴行也保留。字幕可能包含对白，不能保证全部适合演唱。没有人工字幕或只有自动转写时返回空歌词。兼容主机可用真实歌声校准，扩展不会推算缺失的时间。

例如，Blender Foundation 的 [Big Buck Bunny](https://www.youtube.com/watch?v=YE7VzlLtp-4) 可以作为公开链接示例。影片原作采用 [CC BY 3.0](https://peach.blender.org/about/) 发布。使用时请按原作要求署名。平台是否提供直连取决于当次响应。需要本地原片时可查看 [Blender 官方下载页](https://peach.blender.org/download/)。自己的上传作品也可以通过 [YouTube Studio 导出](https://support.google.com/youtube/answer/56100?hl=zh-Hans)。

## 本机选轨

YouTube v5 随包附带 [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12)。新版兼容主机制作视频时先检查播放页，保留可用的公开直连，再匿名运行本机引擎，比较完整音画轨。同等清晰度优先选择 H.264。引擎不可用时仍可使用已核验的公开直连。独立歌曲已有完整 AAC 直连时可直接取用。

**本机运行引擎仍需联网访问 YouTube**。搜索、列歌单、取封面和读取字幕不会启动它。

| 主机 | 运行条件 |
| --- | --- |
| Android | 随唱兼容安装包内置 Python 和 QuickJS 运行环境，无需单独安装 yt-dlp |
| 桌面 | 使用系统 Python 3.10 或更高版本。可选用 Node.js 22+、Deno 2.3+ 或 QuickJS 提供 JavaScript 运行环境。运行条件不足时，部分内容可能无法解析 |
| iOS | 保留常规直连及宿主支持的授权 API，本版不运行随包的 Python 引擎 |

即使已授权专用网页登录，新版兼容主机也会先匿名查询。遇到普通登录要求时，只有你明确允许使用的专用会话可供本机引擎使用。Google 只读令牌和外部浏览器 Cookie 不会交给引擎。若视频编号、时长或媒体域名不符，或条目需要额外授权，请使用有权处理的本地文件。

## 授权问题排查

| 现象 | 处理方式 |
| --- | --- |
| 已完成 Google 授权，播放仍提示登录 | 两项授权相互独立。主机支持时可单独打开专用网页登录，确认是否允许本机引擎使用该会话 |
| 没有专用网页登录入口 | 检查当前平台和主机是否支持此功能、插件是否已升级到 v5。包厢网页访客只可匿名访问 |
| 没有 Google 授权入口，或者应用身份未登记 | 检查主机是否已更新并配置了对应平台的 OAuth 客户端。安装插件本身无法创建 Google Cloud 项目 |
| 已授权但歌单为空 | 检查所选账号和 YouTube 频道，确认列表由自己创建。首次使用 YouTube 时可能需要先在官网完成频道设置 |
| HTTP 401 或缺少只读权限 | 在主机重新授权，并允许查看 YouTube 账号 |
| HTTP 403 且提示 API 未启用 | 请应用维护者核对 OAuth 客户端所属的项目，启用 YouTube Data API v3 |
| HTTP 403 且提示配额用尽 | 等待项目配额重置，或联系维护者核对用量。重新登录不会恢复项目额度 |
| 歌单不可访问或条目不存在 | 检查当前账号对该歌单的可见性。被删除、无法查看或正在直播的条目可能无法制作 |

## 应用维护者配置

按 [YouTube 官方授权指南](https://developers.google.com/youtube/data/guides/authentication) 在 Google Cloud 项目中启用 YouTube Data API v3，配置 OAuth 同意界面和对应平台的客户端。宿主仅申请 [`https://www.googleapis.com/auth/youtube.readonly`](https://developers.google.com/identity/protocols/oauth2/scopes#youtube) 只读范围。

- [Android 客户端](https://developer.android.com/identity/authorization)须登记实际包名 与安装包签名证书的 SHA-1。调试签名和发行签名不同，需分别核对。
- 桌面、iOS 需各自支持宿主端的 [原生应用 OAuth 授权流程](https://developers.google.com/identity/protocols/oauth2/native-app)，并使用对应平台的客户端。不能直接沿用 Android 的包名和证书配置。
- 处于 [Testing 状态](https://support.google.com/cloud/answer/15549945?hl=en) 的外部应用须把获准账号加入测试用户。实际可登录的平台取决于宿主版本、Google Cloud 项目设置和设备环境。无需在插件中写入客户端密钥或用户凭据。

## 实现与维护

- 清单声明 `"oauth": "google-youtube-readonly"`、`login`、`lists`。宿主保管登录会话，插件仅通过 `sdk.account.loggedIn` 判断授权状态。授权请求只在主机的 `lists` 和 `parse` 操作中通过 `sdk.request` 发起，使用 [Google 官方示例](https://developers.google.com/youtube/data/sample_requests) 中的 `https://www.googleapis.com/youtube/v3/` 地址。
- [playlists.list](https://developers.google.com/youtube/data/reference/rest/v3/playlists/list) 读取自己的列表和选中歌单的资料。[playlistItems.list](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list) 按页读取条目，再以每批 50 个编号调用 [videos.list](https://developers.google.com/youtube/data/reference/rest/v3/videos/list) 补充标题、作者及真实时长。单首链接仅在公开播放页缺少资料时使用授权补充。搜索、公开网页、封面、字幕和所有媒体请求不带 Google 令牌。
- `sources/youtube/upstream.mjs` 选用 [ytsearch.js 2.1.3](https://github.com/RJRYT/ytsearch.js/tree/f9f5bfc92b65750bc85b7b8aae088177521ecc52) 的搜索与歌单解析功能，按 MIT 许可分发。版本与校验值见 `tools/upstream.lock.json`。在仓库根目录执行 `npm run vendor` 可重建上游代码与许可文本。
- `request.mjs` 代接上游的 Axios 调用。请求限于公开搜索、歌单和对应翻页，统一通过宿主的 `sdk.request`。每次运行使用独立的 QuickJS 上下文。常规公开查询无需安装 Node.js、Python 或另一个应用。
- `main.js` 仅从分享链接提取编号。它从公开播放页读取播放器 JSON，仍缺少标题时再通过 oEmbed 获取公开资料。公开页面结构可能变化。[YouTube Data API 的视频资源](https://developers.google.com/youtube/data/reference/rest/v3/videos)提供元数据，不能保证播放文件可用。
- 清单另声明 `"extractor": "yt-dlp"` 和 `"extractorSession": "youtube-web"`。宿主只在音轨或视频阶段通过 `canExtract` 声明引擎可用。插件返回 `extractor` 和规范化的 `url`。仅当匿名播放页明确要求普通登录且宿主传入 `canExtractSession=true` 时才额外返回 `useSession=true`。该标记请求宿主检查授权，不能作为用户已同意的证明。
- v5 通过两次调用中的 `videoCodecs` 数组识别兼容主机。按实际能力列出 `avc`、`vp9`、`av1`，以及附加的 `webm` 容器与 `opus` 音频支持。新编码仅用于分轨视频，`format: "mp4"` 表示组装后的容器。缺少该数组时沿用旧版协议。
- 首轮可随引擎请求附上已核验的匿名直连计划 `fallback` 和按短边记录的 `fallbackHeight`。二次调用只需传回 `fallbackHeight`。当公开直连画质更高、同分辨率可避免视频转码或引擎没有兼容组合时，插件可返回 `{useFallback:true}`，由宿主使用同一请求保留的公开计划。专用会话使用独立的选轨下标。
- 宿主调用后将筛选后的格式列表放入 `extracted` 并设置 `canExtract=false`，插件据此选轨。专用会话的结果另有 `extracted.privateSession=true` 与 `canExtractSession=true`，每行 `slot` 是本次筛选后列表中从 0 起算的下标。脚本不接收对应网址与请求头，只返回 `slot`、可选的 `audioSlot`、`format` 和 `chunkBytes`。宿主再次核对编号、域名、轨道与请求头。文件来源与校验步骤见[第三方模块更新流程](UPSTREAM.md)。
- 媒体计划仅接受与所选编号一致且允许播放的完整媒体，主机保留 `*.googlevideo.com` 的原始 HTTPS 地址。封面来自 `i.ytimg.com`。字幕只读取相同视频编号的 `www.youtube.com/api/timedtext`。插件不向宿主提供额外执行参数、浏览器会话或远程组件地址。Google 对内嵌浏览器授权的限制见 [原生应用 OAuth 指南](https://developers.google.com/identity/protocols/oauth2/native-app#disallowed-useragent)。
