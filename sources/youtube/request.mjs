// ytsearch.js 的 HTTP 适配器。每次 QuickJS 运行只绑定一个请求函数，所有 HTTP 仍由宿主执行。
let send
export const AxiosError = Error

/** 绑定本次只读查询。被上游包装的请求错误需要保留阶段和冷却秒数。 */
export async function withRequest(request, work) {
  if (send) throw new Error("上一项 YouTube 请求尚未完成")
  let failure
  send = async (url, body) => {
    try { return await request(url, body) }
    catch (error) { failure = error; throw error }
  }
  try { return await work() }
  catch (error) { throw failure || error }
  finally { send = undefined }
}

// 只允许上游拼装公开的搜索、播放列表和对应的翻页请求。忽略它自带的请求头与网络选项。
export default {
  async get(url, options) {
    if (!/^https:\/\/www\.youtube\.com\/(?:results|playlist)$/.test(url)) throw new Error("不支持该页面")
    const query = Object.entries(options.params).map(([k, v]) =>
      encodeURIComponent(k) + "=" + encodeURIComponent(String(v))).join("&")
    return { data: await send(url + "?" + query) }
  },
  async post(url, data) {
    if (!/^https:\/\/www\.youtube\.com\/youtubei\/v1\/(?:search|browse)\?key=[A-Za-z0-9_-]{16,120}$/.test(url) ||
        typeof data?.continuation !== "string" || !data.continuation || data.continuation.length > 32768)
      throw new Error("未提供可用的下一页")
    const version = data.context?.client?.clientVersion
    if (typeof version !== "string" || !/^[0-9.]{1,50}$/.test(version)) throw new Error("页面版本已变化")
    const body = JSON.stringify({
      context: {client: {clientName: "WEB", clientVersion: version}},
      continuation: data.continuation
    })
    return { data: JSON.parse(await send(url, body)) }
  }
}
