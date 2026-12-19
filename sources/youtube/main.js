/**
 * 随唱 SDK 1。输入为宿主给定的操作、分享文本或已选条目标识和受限网络能力。
 * 返回选择列表、媒体计划、同步歌词或冷却提示。登录或平台限制通过中文错误解释。
 * 播放地址、字幕临时参数和页面原文仅在本次操作期间使用，不写入曲库。
 */
async function run(action, input, sdk) {
  "use strict"

  // 这里只能知道 Google 只读授权是否可用。网页会话的状态和凭据由宿主独立管理。
  const signed = !input.guest && sdk.account?.loggedIn === true
  const site = "https://www.youtube.com/"
  const musicSite = "https://music.youtube.com/"
  const videoID = /^[a-zA-Z0-9_-]{11}$/
  const listID = /^[a-zA-Z0-9_-]{10,150}$/
  const headers = { "User-Agent": "Suichang/0.2.0", Referer: site }
  const clean = (s, max = 230) => typeof s === "string"
    ? s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, max) : ""
  const rows = list => Array.isArray(list) ? list.filter(x => x && typeof x === "object") : []
  const watch = (id, music) => (music ? musicSite : site) + "watch?v=" + id
  const poster = id => "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"
  const mediaKey = (id, music) => (music ? "music-" : "video-") + id

  // 只识别媒体编号，不将分享参数或嵌入地址的任意路径传给网络层。
  function share(raw) {
    const links = String(raw || "").slice(0, 16000).replace(/&amp;/gi, "&")
      .match(/https?:\/\/[a-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+/gi) || []
    for (const link of links) {
      const parsed = /^https?:\/\/((?:(?:www|m|music)\.)?youtube\.com|(?:www\.)?youtu\.be|(?:www\.)?youtube-nocookie\.com)(?::443)?\/([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i
        .exec(link.replace(/[.,)\]']+$/, ""))
      if (!parsed) continue
      const host = parsed[1].toLowerCase()
      const path = parsed[2].replace(/\/$/, "")
      const params = Object.create(null)
      for (const field of (parsed[3] || "").split("&")) {
        const k = field.split("=", 1)[0]
        if (k !== "v" && k !== "list") continue
        let value
        try { value = decodeURIComponent(field.slice(k.length + 1)) }
        catch { throw new Error("YouTube 分享链接有误，请重新复制") }
        if (!value || (k in params && params[k] !== value)) throw new Error("YouTube 链接中的编号有冲突，请只分享一个条目")
        params[k] = value
      }
      let id
      if (host === "youtu.be" || host === "www.youtu.be") id = path
      else if (host.endsWith("youtube-nocookie.com")) id = /^embed\/([^/]+)$/.exec(path)?.[1]
      else if (path === "watch") id = params.v
      else if (path !== "playlist") id = /^(?:shorts|embed|v|live)\/([^/]+)$/.exec(path)?.[1]
      if (id && (!videoID.test(id) || (params.v && params.v !== id)))
        throw new Error("YouTube 视频编号有误，请复制完整的视频链接")
      const music = host === "music.youtube.com"
      // 自动混播和私人队列没有稳定的公开条目顺序，只选链接中明确指定的单曲。
      const auto = /^(?:RD|WL$|LL$)/.test(params.list || "")
      if (path === "playlist" && !id && auto) throw new Error("这是混播或私人队列，请分享单首曲目或公开歌单")
      if (params.list && !auto && (path === "playlist" || id)) {
        if (!listID.test(params.list)) throw new Error("YouTube 歌单编号不正确")
        return { id, music, list: params.list }
      }
      if (id) return { id, music }
    }
    throw new Error("请粘贴 YouTube 视频、Shorts、YouTube Music 单曲或公开歌单链接")
  }

  function issue(message, seconds = 0, missingPage = false) {
    const error = new Error(message)
    error.publicMessage = true
    error.missingPage = missingPage
    error.cooldownSeconds = seconds
    throw error
  }

  async function request(url, stage, body) {
    let response
    try {
      response = await sdk.request({
        url, method: body ? "POST" : "GET", auth: false, body: body || "",
        headers: body ? { ...headers, "Content-Type": "application/json", Origin: "https://www.youtube.com" } : headers
      })
    } catch (_) { issue("无法连接 YouTube " + stage + "，请检查网络或改用本地文件", 0, stage === "播放页") }
    const status = response.status
    if (status === 429) issue("YouTube " + stage + "请求过于频繁（HTTP 429），请暂停批量操作", 90)
    if (status === 401 || status === 403)
      issue("YouTube " + stage + "未获授权（HTTP " + status + "），请确认访问权限或补充本地文件")
    if (status === 404 || status === 410) issue("YouTube " + stage + "不存在或已下架（HTTP " + status + "）")
    if (status !== 200) issue("YouTube " + stage + "请求失败（HTTP " + status + "）",
      0, stage === "播放页" && [500, 502, 503, 504].includes(status))
    return response.text || ""
  }

  // 账号状态由宿主管理。这里只能申请指定资源的只读请求，不读取或保存令牌。
  function signIn(message) {
    const error = new Error(message)
    error.login = true
    throw error
  }

  function apiFailure(status, failure, stage) {
    const reasons = [failure?.status, ...rows(failure?.errors).map(row => row.reason),
      ...rows(failure?.details).map(row => row.reason)].map(x => clean(x, 80).replace(/_/g, "").toLowerCase())
    const has = (...names) => names.some(name => reasons.includes(name))
    const label = "YouTube " + stage + "（HTTP " + status + "）"
    if (status === 401 || has("autherror", "unauthenticated", "invalidcredentials"))
      signIn(label + "授权已失效，请在主机上重新登录 Google 账号")
    if (has("accessnotconfigured", "servicedisabled", "apinotactivated", "consumerinvalid"))
      issue(label + "请应用维护者在对应的 Google Cloud 项目中启用 YouTube Data API v3 并核对 OAuth 客户端")
    if (has("youtubesignuprequired")) issue(label + "请先在 YouTube 官网完成频道设置")
    if (has("insufficientpermissions", "accesstokenscopeinsufficient"))
      signIn(label + "缺少 YouTube 只读权限，请重新登录并允许查看 YouTube 账号")
    if (has("quotaexceeded", "dailylimitexceeded", "dailylimitexceededunreg"))
      issue(label + "应用的 YouTube Data API 配额已用尽，请等配额重置或联系维护者。重复登录不会恢复额度")
    if (status === 429 || has("ratelimitexceeded", "userratelimitexceeded", "resourceexhausted"))
      issue(label + "查询过于频繁，请暂停刷新歌单", 90)
    if (status === 403) issue(label + "账号无权读取此内容，请核对频道、歌单可见性和授权范围")
    if (status === 404 || status === 410) issue(label + "条目不存在或当前账号不可见，请重新选择")
    if (has("invalidpagetoken")) issue(label + "歌单内容已变化，请刷新后再选择")
    if (has("playlistoperationunsupported")) issue(label + "平台不支持读取此列表，请改用单曲链接")
    issue(label + "读取失败，请稍后再试")
  }

  async function api(resource, params, stage) {
    if (!signed) signIn("请在主机上登录 Google 账号并授权读取 YouTube 歌单")
    if (!["playlists", "playlistItems", "videos"].includes(resource)) issue("未知的 YouTube 只读操作")
    const query = Object.entries(params).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&")
    const url = "https://www.googleapis.com/youtube/v3/" + resource + "?" + query
    let response
    try {
      response = await sdk.request({url, method: "GET", auth: true, headers: {Accept: "application/json"}})
    } catch {
      issue("未能读取 YouTube " + stage + "，请检查主机网络及 Google 账号授权")
    }
    let data
    try { data = JSON.parse(response.text) } catch {}
    if (response.status !== 200 || data?.error)
      apiFailure(response.status === 200 ? Number(data.error.code) || 500 : response.status, data?.error, stage)
    if (!data || typeof data !== "object" || (data.items != null && !Array.isArray(data.items)))
      issue("YouTube " + stage + "返回的资料格式异常，请稍后刷新")
    return data
  }

  // 每页至多 50 项。歌单内容为补全 videos 元数据预留十次请求，合计不超过宿主的 24 次预算。
  async function readPages(resource, params, stage, limit) {
    const values = []
    const used = new Set()
    let token = ""
    let total = 0
    for (let n = 0; n < limit; n++) {
      const page = await api(resource, {...params, maxResults: 50, ...(token ? {pageToken: token} : {})}, stage)
      const batch = rows(page.items)
      if (batch.length > 50) issue("YouTube 歌单分页异常，请重新选择")
      values.push(...batch)
      total = Math.max(total, Number(page.pageInfo?.totalResults) || 0)
      token = page.nextPageToken
      if (!token) break
      if (typeof token !== "string" || !/^[\x21-\x7e]{1,2048}$/.test(token) || used.has(token))
        issue("YouTube 歌单分页失效，请刷新后再选择")
      used.add(token)
    }
    return {values, total, partial: !!token}
  }

  const listParams = {part: "snippet,contentDetails,status",
    fields: "nextPageToken,pageInfo(totalResults),items(id,snippet(title),contentDetails(itemCount),status(privacyStatus))"}

  async function library() {
    if (input.guest) issue("请在主机上查看个人歌单")
    const page = await readPages("playlists", {...listParams, mine: true}, "我的歌单", 20)
    const found = new Map()
    for (const entry of page.values) {
      const key = entry.id
      if (typeof key !== "string" || !listID.test(key) || found.has(key)) continue
      const count = entry.contentDetails?.itemCount
      const visibility = {public: "公开", private: "私人", unlisted: "不公开列出"}[entry.status?.privacyStatus]
      const artist = [Number.isSafeInteger(count) && count >= 0 ? count + " 项" : "", visibility].filter(Boolean).join(" · ")
      const path = "playlist?list=" + key
      found.set(key, {key, title: clean(entry.snippet?.title) || "YouTube 歌单", artist,
        link: musicSite + path, videoLink: site + path})
    }
    const items = Array.from(found.values())
    return {title: "我的 YouTube 歌单", items, expected: Math.max(page.total, items.length), partial: page.partial}
  }

  function secondsFromISO(value) {
    const m = /^P(?:(\d{1,3})D)?(?:T(?:(\d{1,3})H)?(?:(\d{1,3})M)?(?:(\d{1,6}(?:\.\d{1,6})?)S)?)?$/.exec(value || "")
    return m ? (Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 +
      (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0) : 0
  }

  // videos.list 结果可能调序或省略无权访问的编号，按编号关联，绝不按返回位置替换曲目。
  async function videoInfo(ids) {
    const info = new Map()
    for (let start = 0; start < ids.length; start += 50) {
      const batch = ids.slice(start, start + 50)
      const data = await api("videos", {part: "snippet,contentDetails", id: batch.join(","),
        fields: "items(id,snippet(title,channelTitle,liveBroadcastContent),contentDetails(duration))"}, "曲目资料")
      for (const row of rows(data.items)) {
        if (!batch.includes(row.id)) continue
        const snippet = row.snippet
        info.set(row.id, {title: clean(snippet?.title), artist: clean(snippet?.channelTitle),
          isLive: ["live", "upcoming"].includes(snippet?.liveBroadcastContent),
          seconds: secondsFromISO(row.contentDetails?.duration)})
      }
    }
    return info
  }

  async function personalPlaylist(id) {
    const details = await api("playlists", {...listParams, id}, "歌单详情")
    const list = rows(details.items).find(x => x.id === id)
    if (!list) issue("当前 Google 账号无法查看该 YouTube 歌单，请检查频道与歌单权限，或分享单曲")
    const page = await readPages("playlistItems", {part: "snippet,contentDetails", playlistId: id,
      fields: "nextPageToken,pageInfo(totalResults),items(snippet(title,playlistId,resourceId(kind,videoId),videoOwnerChannelTitle),contentDetails(videoId))"},
      "歌单内容", 10)
    const ordered = new Map()
    for (const row of page.values) {
      const snippet = row.snippet
      const resource = snippet?.resourceId
      const key = row.contentDetails?.videoId || resource?.videoId
      if ((snippet?.playlistId && snippet.playlistId !== id) || (resource?.videoId && resource.videoId !== key))
        issue("YouTube 返回的曲目与所选歌单不符，请刷新后重试")
      if (resource?.kind && resource.kind !== "youtube#video") continue
      if (typeof key !== "string" || !videoID.test(key) || ordered.has(key)) continue
      ordered.set(key, snippet)
    }
    if (!ordered.size) issue("此 YouTube 歌单为空或没有当前账号可读的曲目")
    const videos = await videoInfo(Array.from(ordered.keys()))
    const entries = Array.from(ordered, ([id, snippet]) => {
      const info = videos.get(id)
      return {id, title: info?.title || snippet?.title, author: {name: info?.artist || snippet?.videoOwnerChannelTitle},
        seconds: info?.seconds, isLive: info?.isLive}
    })
    return {title: list.snippet?.title, entries, expected: Math.max(Number(list.contentDetails?.itemCount) || 0, page.total),
      partial: page.partial}
  }

  function item(id, music, title, artist, seconds, group = "") {
    if (typeof id !== "string" || !videoID.test(id) || !clean(title)) throw new Error("YouTube 未返回有效的曲目资料")
    const length = Number(seconds)
    return { key: mediaKey(id, music), link: watch(id, music), title: clean(title),
      artist: clean(artist, 170) || (music ? "YouTube Music" : "YouTube"),
      duration: length > 0 && length <= 86400 ? Math.round(length * 1000) : 0,
      group: clean(group, 180), cover: poster(id) }
  }

  async function collection({ list, music, id, query }) {
    // 分享链接总是先尝试公共页面。仅在页面确实缺少目标条目时按需使用已获准的只读接口。
    let publicCalls = 0
    const send = (url, body) => {
      publicCalls++
      return request(url, list ? "歌单" : "搜索", body)
    }
    const available = row => row && typeof row.id === "string" && videoID.test(row.id) && !row.isLive && clean(row.title) &&
      !/^\[?(private video|deleted video|unavailable video|私人视频|已删除的视频)\]?$/i.test(row.title)
    let result
    let failed
    try {
      result = list ? await YouTubeVendor.playlist(send, list)
        : { entries: await YouTubeVendor.search(send, query) }
    } catch (error) {
      if (error.cooldownSeconds) throw error
      if (error.code === "RATE_LIMIT") issue("YouTube 请求过于频繁，请暂停批量操作", 90)
      failed = error
    }
    // 私人列表最坏需 21 次 API 调用。预留足够预算，不在翻页故障或限流时重查整个列表。
    if (list && signed && publicCalls <= 3 &&
        !rows(result?.entries).some(row => available(row) && (!id || row.id === id))) {
      result = await personalPlaylist(list)
    }
    if (!result) {
      if (failed?.publicMessage) throw failed
      if (list) issue("无法读取这个 YouTube 歌单，请确认已公开，或用 Google 只读授权读取自己的歌单")
      issue("YouTube 没有返回可读取的搜索结果，请更换关键词或粘贴链接")
    }
    const title = clean(result.title, 150) || (list ? "YouTube 歌单" : (music ? "音乐" : "视频") + " · " + query)
    const items = []
    const seen = new Set()
    for (const row of rows(result.entries)) {
      if (!available(row) || seen.has(row.id)) continue
      seen.add(row.id)
      items.push(item(row.id, music, row.title, row.author?.name, row.seconds, list ? title : ""))
    }
    if (!items.length) throw new Error("未找到可用的 YouTube 条目，请检查歌单或分享单曲")
    if (id && !seen.has(id)) throw new Error("当前曲目未包含在可读取的歌单中，请复制不带 list 参数的单曲链接")
    const partial = !!list && (result.partial || result.expected > items.length)
    return { title: partial ? title + " · 已读取 " + items.length + " 项" : title, video: !music,
      playlist: !!list, expected: Math.max(Number(result.expected) || 0, items.length), items,
      selectedKey: id ? mediaKey(id, music) : items[0].key, book: list ? mediaKey(list, music) : "" }
  }

  // 只读取页面中播放器的 JSON 对象，不执行远端脚本，不处理播放器挑战。
  function playerObject(html) {
    const match = /(?:\bytInitialPlayerResponse|window\["ytInitialPlayerResponse"\])\s*=\s*\{/g.exec(html)
    if (!match) return null
    const start = match.index + match[0].length - 1
    let depth = 0
    let quoted = false
    for (let i = start; i < html.length && i - start <= 3 * 1024 * 1024; i++) {
      const c = html[i]
      if (quoted && c === "\\") { i++; continue }
      if (c === '"') quoted = !quoted
      if (quoted) continue
      if (c === "{" && ++depth > 150) return null
      if (c === "}" && --depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)) } catch { return null }
      }
    }
    return null
  }

  async function player(id) {
    const html = await request(watch(id, false), "播放页")
    const p = playerObject(html)
    if (!p && /unusual traffic|confirm you.re not a bot|consent\.youtube\.com|recaptcha|异常流量|人机验证/i.test(html))
      issue("YouTube 要求额外验证，请在官网核实访问权限或使用本地文件")
    if (p?.videoDetails?.videoId && p.videoDetails.videoId !== id)
      throw new Error("YouTube 返回的媒体编号与所选条目不符，请重新选择")
    return p
  }

  async function single({ id, music }) {
    const p = await player(id)
    const details = p?.videoDetails
    let title = details?.title
    let author = details?.author
    let seconds = Number(details?.lengthSeconds) || 0
    if (!clean(title)) {
      try {
        const json = await request(site + "oembed?url=" + encodeURIComponent(watch(id, false)) + "&format=json", "公开资料")
        let info
        try { info = JSON.parse(json) } catch {}
        title = info?.title
        author = clean(author) || info?.author_name
      } catch (error) {
        if (!signed || error.cooldownSeconds) throw error
      }
    }
    // 公开标题足以加入选择列表。可见的条目不能因只读授权过期而受影响。
    if (signed && !clean(title)) {
      const info = (await videoInfo([id])).get(id)
      title = info?.title
      author = clean(author) || info?.artist
      seconds = seconds || info?.seconds
    }
    const track = item(id, music, title, author, seconds)
    // 单首链接已经拿到播放页，无需再次请求就能在选择前说明限制。制作时会重新取时效地址。
    let hint = ""
    try { mediaPlan(p, id, music, track.duration) }
    catch (error) {
      hint = error.webLogin && !input.guest
        ? error.hint + "，可单独授权专用网页登录或使用本地文件 · "
        : error.hint ? error.hint + "，需本地文件 · "
        : p?.playabilityStatus?.status === "OK" || !p ? "暂缺完整直连，制作时再查 · " : "仅公开资料，需本地文件 · "
    }
    return { title: hint + track.title.slice(0, 165), video: !music, playlist: false,
      expected: 1, selectedKey: track.key, items: [track] }
  }

  // 同一种限制分别给出选曲时的简短标记和制作时的完整原因。
  function blocked(hint, message, webLogin = false) {
    const error = new Error(message)
    error.hint = hint
    error.webLogin = webLogin
    throw error
  }

  // 解析匿名页面的明确限制，避免把验证、付费或受保护内容当作一般的登录请求。
  function playable(p, id, allowMissing = false) {
    const state = p?.playabilityStatus
    const status = state?.status
    const screen = state?.errorScreen?.playerErrorMessageRenderer
    const text = value => clean(value, 500) || clean(value?.simpleText, 500) ||
      rows(value?.runs).slice(0, 20).map(x => clean(x.text, 200)).join("")
    const reasons = [state?.reason, state?.subreason, screen?.reason, screen?.subreason,
      ...(Array.isArray(state?.messages) ? state.messages.slice(0, 10) : [])]
    const reason = reasons.map(text).join(" ")
    const source = p?.streamingData
    if (status !== "OK" && /country|region|location|地区|地區|国家|國家|地域|お住まいの国/i.test(reason))
      blocked("当前地区不可用", "YouTube 在当前地区不提供该内容，请选择其他作品或使用有权使用的本地文件")
    if (status === "AGE_CHECK_REQUIRED" || p?.age_limit >= 18 ||
        (status !== "OK" && /\bage\b|age[- ]restricted|18\+|年龄|年齡|年齢/i.test(reason)))
      blocked("需年龄验证", "YouTube 要求年龄或额外验证，请在官网核实访问权限或使用本地文件")
    if (p?.videoDetails?.isPrivate || (status !== "OK" && /\bprivate\b|私人视频|私人影片|私密|非公開/i.test(reason)))
      blocked("私人视频", "YouTube 私人条目没有可用的完整播放信息，请使用自己的本地文件")
    if (status !== "OK" && /\bmembers?\b|membership|join this channel|premium|purchase|payment|\bpaid\b|\brent\b|\bsubscribers?\b|会员|會員|付费|付費|购买|購買|メンバー/i.test(reason))
      blocked("需会员或购买授权", "YouTube 要求会员或购买授权，请使用已获授权的本地文件")
    if (status === "LIVE_STREAM_OFFLINE" || p?.videoDetails?.isLive || p?.videoDetails?.isUpcoming)
      blocked("尚无完整回放", "直播或首播尚未提供完整回放，请等回放发布后再导入")
    if (state?.paidContentOverlay || state?.isPreview || p?.is_preview || p?.has_drm ||
        source?.licenseInfos?.length || source?.drmFamilies?.length ||
        (status === "LOGIN_REQUIRED" && (/\bdrm\b|preview.only|预览|預覽|受保护/i.test(reason) ||
          [...rows(source?.formats), ...rows(source?.adaptiveFormats)].some(row =>
            row.drmFamilies?.length || row.drmTrackType || row.licenseInfos?.length ||
            row.has_drm || row.isPreview || row.is_preview))))
      blocked("预览或受保护内容", "该条目包含预览或受保护内容，请使用另行授权的本地文件")
    if (status === "CONTENT_CHECK_REQUIRED" || (status !== "OK" &&
        /captcha|\bbots?\b|robot|unusual traffic|identity|verify|verification|confirm (?:it|you|your)|consent|challenge|验证码|驗證碼|验证|驗證|确认身份|確認身份|机器人|機器人|异常流量|異常流量|本人確認|ロボット/i.test(reason)))
      blocked("需额外验证", "YouTube 要求额外验证，请在官网检查访问权限或使用本地文件")
    if (status === "LOGIN_REQUIRED" &&
        /copyright|restricted|restriction|blocked|removed|unavailable|(?:not|n['’]t) available|\b(?:403|429)\b|版权|版權|受限|限制|无法观看|無法觀看|下架|著作権|視聴できません/i.test(reason))
      blocked("内容受限", "YouTube 已限制此内容的访问，请在官网确认权限或使用另行授权的本地文件")
    if (status === "LOGIN_REQUIRED")
      blocked(signed ? "只读授权不含播放" : "平台要求登录",
        (signed ? "Google 只读授权只用于歌单和资料。" : "") +
        (input.guest ? "YouTube 要求登录，访客只能查看公开内容，请使用有权使用的本地文件"
          : "YouTube 要求登录，可在支持此功能的主机上单独授权专用网页登录，或使用有权使用的本地文件"), true)
    if (status !== "OK" || (p.videoDetails?.videoId ? p.videoDetails.videoId !== id : !allowMissing))
      throw new Error("YouTube 未提供可用的完整播放信息，请检查授权或使用本地文件")
  }

  function completeMedia(row, duration) {
    if (row.signatureCipher || row.cipher || row.drmFamilies?.length || row.drmTrackType ||
        row.licenseInfos?.length || row.has_drm || row.isPreview || row.is_preview || row.fragments?.length ||
        row.type === "FORMAT_STREAM_TYPE_OTF") return false
    const ms = Number(row.approxDurationMs)
    return row.approxDurationMs == null || (Number.isFinite(ms) && ms > 0 && !differentLength(duration, ms))
  }

  function mediaUrl(row, duration) {
    const url = row.url
    if (!completeMedia(row, duration)) return ""
    if (typeof url !== "string" || url.length > 8192 || /[\s\\<>"#\u0000-\u001f\u007f]/.test(url) ||
        !/^https:\/\/(?:[a-z0-9-]+\.)+googlevideo\.com\/videoplayback(?:\?|\/)/i.test(url)) return ""
    if (/(?:[?&](?:range|sq|start|end)=|\/(?:range|sq)\/|[?&]source=yt_live_broadcast)/i.test(url)) return ""
    const expiry = /(?:[?&]expire=|\/expire\/)(\d{10})(?:[&/]|$)/.exec(url)
    if (expiry && Number(expiry[1]) * 1000 <= Date.now() + 5000) return ""
    return url
  }

  // 展示长度经常按整秒取整，允许少量封装差异。播放页与媒体同时被换成短片时仍以用户选择为准。
  function differentLength(reference, actual) {
    return reference > 0 && actual > 0 && Math.abs(reference - actual) > Math.max(2500, reference * 0.03)
  }

  // videoCodecs 同时标记新版宿主支持两阶段比较和公开直连回退。旧宿主保留原有交互。
  const modern = Array.isArray(input.videoCodecs)
  const codecs = modern ? input.videoCodecs : ["avc"]

  // 竖屏也按短边比较。缺少宽度时只按已知高度判断，避免把竖屏短片误报成 4K。
  function resolution(row) {
    const {height, width} = row
    if (!Number.isInteger(height) || height <= 0) return 0
    if (!modern) return height <= 1080 ? height : 0
    if (width == null) return height <= 2160 ? height : 0
    if (!Number.isInteger(width) || width <= 0 || Math.max(width, height) > 3840) return 0
    const shortSide = Math.min(width, height)
    return shortSide <= 2160 ? shortSide : 0
  }

  // 只为宿主实际可合成的分离画面接受新编码。保留 8 位 SDR，合流必须能直接播放。
  function videoCodec(row) {
    if (row.dynamic_range && row.dynamic_range !== "SDR") return ""
    if (row.ext === "mp4" && /^(?:avc[13](?:\.[a-f0-9]{4,8})?|h264)$/i.test(row.vcodec))
      return codecs.includes("avc") ? "avc" : ""
    if (row.acodec !== "none" || !(row.ext === "mp4" || (row.ext === "webm" && codecs.includes("webm"))))
      return ""
    if (codecs.includes("vp9") && /^(?:vp9(?:\.0)?|vp09\.00\.\d{2}\.08(?:\.\d{2})*)$/i.test(row.vcodec))
      return "vp9"
    if (codecs.includes("av1") && /^(?:av1|av01\.0\.\d{2}[MH]\.08(?:\.\d{1,3})*)$/i.test(row.vcodec))
      return "av1"
    return ""
  }

  function mediaPlan(p, id, music, expected, allowExtractor = false) {
    let loginRequired = false
    try { playable(p, id, allowExtractor) }
    catch (error) {
      if (!error.webLogin || !allowExtractor || (!modern && input.canExtractSession !== true)) throw error
      loginRequired = true
    }
    const selected = Number(expected) || 0
    const reported = Number(p.videoDetails?.lengthSeconds) * 1000 || 0
    if (differentLength(selected, reported))
      throw new Error("YouTube 播放时长与所选条目不符，请重新选择或使用完整的本地文件")
    if (loginRequired) return engineRequest(id, input.canExtractSession === true)
    if (!p.videoDetails?.videoId) return engineRequest(id)
    const duration = selected || reported
    const source = p.streamingData || {}
    const mp4 = r => /^video\/mp4\b/i.test(r.mimeType) && /\bavc[13]\b/i.test(r.mimeType)
    const aac = r => /\bmp4a\b/i.test(r.mimeType)
    const video = r => codecs.includes("avc") && mp4(r) && resolution(r) > 0
    const audio = r => /^audio\/mp4\b/i.test(r.mimeType) && aac(r)
    const select = (choices, accepts) => rows(choices).filter(accepts).sort((a, b) =>
      Number(!!b.audioTrack?.audioIsDefault) - Number(!!a.audioTrack?.audioIsDefault) ||
      resolution(b) - resolution(a) || (b.bitrate || 0) - (a.bitrate || 0))
      .find(row => mediaUrl(row, duration))
    const common = { headers: { ...headers, Referer: watch(id, false) }, chunkBytes: 4194304 }
    const audioUrl = select(source.adaptiveFormats, audio)?.url
    if (music && audioUrl) return { ...common, url: audioUrl, format: "m4a" }
    if (!music) {
      const complete = select(source.formats, r => video(r) && aac(r))
      const picture = audioUrl && select(source.adaptiveFormats, r => video(r) && !aac(r))
      const separate = picture && (!complete || (modern && resolution(picture) > resolution(complete)))
      const best = separate ? picture : complete
      if (best) {
        const direct = { ...common, url: best.url, ...(separate ? {audioUrl} : {}), format: "mp4" }
        if (!modern || !allowExtractor) return direct
        return { ...engineRequest(id), fallback: direct, fallbackHeight: resolution(best) }
      }
    }
    if (allowExtractor) {
      const candidates = [...rows(source.formats), ...rows(source.adaptiveFormats)]
      // 无兼容直连时只补查一次。若全部为受保护内容或节选，维持原限制。
      if (!candidates.length || candidates.some(row => !row.drmFamilies?.length && !row.drmTrackType &&
          !row.licenseInfos?.length && !row.has_drm && !row.isPreview && !row.is_preview &&
          !differentLength(duration, Number(row.approxDurationMs))))
        return engineRequest(id)
    }
    throw new Error(music
      ? "YouTube Music 没有提供完整的 AAC 音轨直连，请在编辑器中补充本地音频"
      : "YouTube 没有提供完整的 H.264 与 AAC 直连，请导入有权使用的本地视频")
  }

  function engineRequest(id, useSession = false) {
    // useSession 只请求宿主检查这一次解析的授权。凭据不会进入插件、链接或命令参数。
    return { extractor: "yt-dlp", url: watch(id, false), ...(useSession ? {useSession: true} : {}) }
  }

  // 引擎仅返回候选，宿主负责实际文件传输。分离音画共用同一请求头，因此不能混用不同客户端。
  function extractedPlan(info, id, music) {
    if (input.canExtract !== false || input.guest || input.original || info?.id !== id)
      throw new Error("YouTube 解析结果与所选编号或请求不符，请重新选择")
    if (info.has_drm || info.is_preview || info.is_live || info.is_upcoming || Number(info.age_limit) >= 18 ||
        ["private", "subscriber_only", "premium_only", "needs_auth"].includes(info.availability) ||
        ["is_live", "is_upcoming", "post_live"].includes(info.live_status))
      throw new Error("YouTube 未提供可用的完整公开媒体，请使用有权使用的本地文件")
    // 专用会话的地址和请求头只留在宿主。二阶段可见的下标只在当次操作中有效。
    const privateSession = info.privateSession === true
    const exposed = obj => ["url", "audioUrl", "http_headers", "headers", "cookies", "cookie"].some(key => key in obj)
    if (("privateSession" in info && typeof info.privateSession !== "boolean") ||
        !Array.isArray(info.formats) || info.formats.length > 160 ||
        (privateSession && (input.canExtractSession !== true || exposed(info))) ||
        info.formats.some((row, index) => !row || typeof row !== "object" || Array.isArray(row) ||
          (privateSession ? row.slot !== index || exposed(row) : "slot" in row)))
      throw new Error("YouTube 解析结果与本次授权或格式列表不符，请重新选择")
    const ms = Math.round(Number(info.duration) * 1000)
    if (!Number.isSafeInteger(ms) || ms <= 0 || ms > 86400000 || differentLength(Number(input.duration), ms))
      throw new Error("YouTube 解析时长缺失或与所选条目不符，请重新选择或使用完整的本地文件")

    const sounds = []
    const videos = []
    const watchPage = watch(id, false)
    const maxSize = (music ? 512 : 2048) * 1024 * 1024
    for (const row of info.formats) {
      if (row.protocol !== "https") continue
      const source = privateSession ? row.slot : mediaUrl(row, ms)
      if (privateSession ? !completeMedia(row, ms) : !source) continue
      const size = Number(row.filesize)
      if (row.filesize != null && (!Number.isSafeInteger(size) || size <= 0 || size > maxSize)) continue
      const h = row.http_headers
      const agent = typeof h?.["User-Agent"] === "string" && /^[\x20-\x7e]{1,2047}$/.test(h["User-Agent"])
        ? h["User-Agent"].trim() : ""
      const referer = h?.Referer === site || h?.Referer === watchPage ? h.Referer : ""
      const aac = /^(?:mp4a\.40\.(?:2|5|29)|aac)$/i.test(row.acodec)
      const common = {source, size: size || 0, agent, referer}
      if (row.vcodec === "none") {
        const opus = !music && codecs.includes("opus") && /^opus$/i.test(row.acodec) &&
          (row.audio_channels == null || row.audio_channels === 1 || row.audio_channels === 2) &&
          (row.ext === "mp4" || (row.ext === "webm" && codecs.includes("webm")))
        if (opus || (aac && (row.ext === "m4a" || row.ext === "mp4")))
          sounds.push({...common, aac, bitrate: Number(row.abr || row.tbr) || 0})
      } else if (!music && (aac || row.acodec === "none")) {
        const codec = videoCodec(row)
        const height = resolution(row)
        if (codec && height) videos.push({...common, height, avc: codec === "avc", muxed: aac,
          bitrate: Number(row.tbr) || 0})
      }
    }
    const plan = (first, audio) => privateSession ? {
      slot: first.source, ...(audio ? {audioSlot: audio.source} : {}),
      format: music ? "m4a" : "mp4", chunkBytes: 4194304
    } : ({
      url: first.source, ...(audio ? {audioUrl: audio.source} : {}), format: music ? "m4a" : "mp4",
      headers: {"User-Agent": first.agent || audio?.agent || headers["User-Agent"],
        Referer: first.referer || audio?.referer || watchPage}, chunkBytes: 4194304
    })
    sounds.sort((a, b) => Number(b.aac) - Number(a.aac) || b.bitrate - a.bitrate)
    if (music && sounds.length) return plan(sounds[0])
    // 只比较本次匿名播放页的 AVC/AAC 直连。专用会话只会返回本轮的选轨下标。
    const fallback = modern && !music && !privateSession && Number.isInteger(input.fallbackHeight) &&
      input.fallbackHeight > 0 && input.fallbackHeight <= 2160 ? input.fallbackHeight : 0
    videos.sort((a, b) => b.height - a.height || Number(b.avc) - Number(a.avc) ||
      Number(b.muxed) - Number(a.muxed) || b.bitrate - a.bitrate)
    for (const video of videos) {
      if (fallback > video.height || (fallback === video.height && !video.avc)) return {useFallback: true}
      if (video.muxed) return plan(video)
      const audio = sounds.find(a => a.source !== video.source && a.size + video.size <= maxSize &&
        (!a.agent || !video.agent || a.agent === video.agent) &&
        (!a.referer || !video.referer || a.referer === video.referer))
      if (audio) return plan(video, audio)
    }
    if (fallback && info.formats.some(row => completeMedia(row, ms))) return {useFallback: true}
    throw new Error(music
      ? "yt-dlp 未取得完整、未受保护的 AAC 音轨，请使用本地音频"
      : modern ? "yt-dlp 未取得本机能完整播放的音画轨，请使用本地视频"
        : "yt-dlp 未取得兼容的 H.264 画面和 AAC 声音，请使用本地视频")
  }

  async function media(id, music) {
    if ("extracted" in input) return extractedPlan(input.extracted, id, music)
    const allowed = input.canExtract === true && !input.guest && !input.original
    let p
    try { p = await player(id) }
    catch (error) {
      if (allowed && error.missingPage) return engineRequest(id)
      throw error
    }
    if (!p && allowed) return engineRequest(id)
    return mediaPlan(p, id, music, input.duration, allowed)
  }

  function captionText(raw) {
    return String(raw || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/?[a-z][^>]{0,180}>/gi, "")
      .replace(/&(?:amp|lt|gt|quot|apos|#x[0-9a-f]+|#[0-9]+);/gi, entity => {
        const key = entity.slice(1, -1)
        if (key[0] !== "#") return ({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"})[key.toLowerCase()] || ""
        const point = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1))
        return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
          ? String.fromCodePoint(point) : ""
      }).replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
  }

  // 保留人工字幕的原始顺序。单行、未标起点的正文和时间错序的行都可供主机校准。
  function captions(raw) {
    if (!raw || raw.length > 2 * 1024 * 1024) return ""
    const lines = []
    const ms = value => typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))
      ? Number(value) : NaN
    const valid = time => Number.isFinite(time) && time >= 0 && time < 86400000
    const pad = n => String(n).padStart(2, "0")
    const time = value => {
      const n = Math.round(value)
      const fraction = String(n % 1000).padStart(3, "0").replace(/0$/, "")
      return pad(Math.floor(n / 60000)) + ":" + pad(Math.floor(n / 1000) % 60) + "." + fraction
    }
    const add = (start, value, end, pieces = []) => {
      const text = captionText(value).trim()
      if (!text || lines.length >= 4000) return
      if (!valid(start)) {
        lines.push(text)
        return
      }
      // 只使用字幕本身提供的词起点和结束时间。缺少词边界时仍保留原句。
      const words = pieces.length > 1 && pieces.every(p => valid(start + p.offset) && p.offset >= 0)
        ? pieces.map(p => "<" + time(start + p.offset) + ">" + captionText(p.text)).join("") : ""
      const stamp = "[" + time(start) + "]"
      const stop = valid(end) && end > start ? "<" + time(end) + ">" : ""
      lines.push(stamp + (words || text).replace(/\n/g, " ") + stop)
    }
    raw = raw.replace(/\r\n?/g, "\n").trim()
    if (/^\{/.test(raw)) {
      let json
      try { json = JSON.parse(raw) } catch { return "" }
      for (const event of rows(json.events)) {
        const start = ms(event.tStartMs)
        const parts = rows(event.segs).filter(s => typeof s.utf8 === "string" && s.utf8)
          .map(s => ({text: s.utf8, offset: ms(s.tOffsetMs)}))
        add(start, parts.map(p => p.text).join(""), start + ms(event.dDurationMs), parts)
      }
    } else if (/^WEBVTT/.test(raw)) {
      const vtt = token => {
        const m = /^(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(token)
        return m && Number(m[2]) < 60 && Number(m[3]) < 60
          ? ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]) : NaN
      }
      for (const block of raw.split(/\n[ \t]*\n+/)) {
        if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue
        const match = /^([^\s]*)[ \t]*-->[ \t]*([^\s]*)[^\n]*\n([\s\S]*)$/m.exec(block)
        if (match) add(vtt(match[1]), match[3], vtt(match[2]))
      }
    } else if (/^(?:<\?xml[^>]*>\s*)?<(?:(?:transcript|timedtext|text)\b|p\s+t=)/i.test(raw)) {
      const pattern = /<(text|p)\b([^>]{0,500})>([\s\S]{1,8192}?)<\/\1>/gi
      const field = (attrs, seconds, millis) => {
        const value = new RegExp("(?:^|\\s)(" + seconds + "|" + millis + ")=[\"'](\\d+(?:\\.\\d+)?)[\"']").exec(attrs)
        return value ? Number(value[2]) * (value[1] === seconds ? 1000 : 1) : NaN
      }
      let block
      while ((block = pattern.exec(raw)) && lines.length < 4000) {
        const start = field(block[2], "start", "t")
        add(start, block[3], start + field(block[2], "dur", "d"))
      }
    } else {
      // 无轴人工字幕也有价值。错误页、限流说明、JSON 数组不作为歌曲正文。
      if (/^(?:<|[\[({]\s*[{"]|\)\]\}'|(?:error|bad request|forbidden|not found|too many requests|sign in|request denied|access denied)\b)/i.test(raw))
        return ""
      for (const line of raw.split("\n", 4000)) add(NaN, line)
    }
    return lines.join("\n")
  }

  async function lyrics(p, id) {
    try { playable(p, id) }
    catch (error) {
      // 字幕只读公开轨道。不能因为没有公开字幕，再向网页会话申请解析。
      if (error.webLogin) return {main: "", translation: ""}
      throw error
    }
    const tracks = rows(p.captions?.playerCaptionsTracklistRenderer?.captionTracks)
    const lang = p.microformat?.playerMicroformatRenderer?.defaultAudioLanguage
    const candidates = tracks.filter(track => track.kind !== "asr" && !/^a\./i.test(track.vssId || "") &&
      typeof track.baseUrl === "string" && track.baseUrl.length < 8192 &&
      /^https:\/\/www\.youtube\.com\/api\/timedtext\?/.test(track.baseUrl) &&
      track.baseUrl.split(/[?&]/).filter(k => k.startsWith("v=")).join("&") === "v=" + id)
    const manual = candidates.find(t => t.languageCode === lang) || candidates[0]
    if (!manual) return { main: "", translation: "" }
    const raw = await request(manual.baseUrl, "字幕")
    return YouTubeVendor.lyricSources({main: captions(raw)}).lyrics
  }

  try {
    if (action === "lists") return await library()
    if (action === "parse") {
      const shareInfo = share(input.link)
      return shareInfo.list ? await collection(shareInfo) : await single(shareInfo)
    }
    if (action === "search") {
      const raw = clean(input.query, 100)
      const music = /^(?:音乐|歌曲|music)\s*[:：]/i.test(raw)
      const query = raw.replace(/^(?:音乐|歌曲|视频|music|video)\s*[:：]\s*/i, "")
      if (!query) throw new Error("请填写要查找的 YouTube 关键词")
      return await collection({ music, query })
    }
    const selected = /^(music|video)-([a-zA-Z0-9_-]{11})$/.exec(input.key)
    if (!selected) throw new Error("无法识别 YouTube 曲目标识，请重新导入")
    const [, kind, id] = selected
    if (action === "art") return { url: poster(id), headers, format: "jpg" }
    if (action === "lyrics") return await lyrics(await player(id), id)
    if ((action === "audio" && kind === "music") || (action === "video" && kind === "video"))
      return await media(id, kind === "music")
    throw new Error("所选条目不支持此 YouTube 操作")
  } catch (error) {
    if (error.login) return { login: true, message: error.message }
    if (error.cooldownSeconds) return { cooldownSeconds: error.cooldownSeconds, message: error.message }
    throw error
  }
}
