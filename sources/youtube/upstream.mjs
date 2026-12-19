// MIT · ytsearch.js 2.1.3。仅引入搜索和歌单，网络请求由同目录 request.mjs 接管。
import { getPlaylistItems, searchYouTube } from "../../.upstream/youtube/dist/main.mjs"
import { withRequest } from "./request.mjs"
export { lyricSources } from "../lyrics.mjs"

// 上游仅用 URL 清除其生成的封面或列表地址中的查询串，独立 QuickJS 上下文没有 DOM。
if (typeof globalThis.URL === "undefined") {
  globalThis.URL = class {
    constructor(value) {
      if (!/^https:\/\/(?:www\.youtube\.com|i\.ytimg\.com)\//.test(value)) throw new Error("无效的页面地址")
      this.base = value.split("?")[0]
    }
    toString() { return this.base }
  }
}
if (typeof globalThis.console === "undefined") globalThis.console = { warn() {} }

/** 返回上游已整理的首批普通视频条目，失败时保留上游状态码。 */
export function search(request, query) {
  return withRequest(request, async () => (await searchYouTube(query, {type: "video", limit: 15})).videos)
}

/** 保留公开歌单次序和总数。单次最多处理 500 项，避免耗尽主机的元数据预算。 */
export function playlist(request, id) {
  return withRequest(request, async () => {
    let page = await getPlaylistItems(id, {limit: 25})
    const title = page.playlist.title
    const expected = page.metadata.totalVideos
    const entries = []
    for (let n = 0; page && n < 20; n++) {
      entries.push(...page.videos)
      if (!page.metadata.hasNextPage || !page.videos.length || n === 19) break
      page = await page.nextPage()
    }
    return { title, expected, entries, partial: !!page?.metadata.hasNextPage }
  })
}
