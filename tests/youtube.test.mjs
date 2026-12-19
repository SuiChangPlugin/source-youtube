import assert from "node:assert/strict";
import test from "node:test";
import {invoke, signed, source} from "./sdk.mjs";

// 缩减后的公开页面结构。所有编号、翻页参数与临时媒体地址均为合成值。
// sdk.mjs 直接加载打包的 ytsearch.js 和插件入口，此处仅替换宿主网络。
const id = "yT_001-2345";
const other = "yT_002-3456";
const list = "PL_demo_tracklist_1";
const site = "https://www.youtube.com/";
const watch = site + "watch?v=" + id;
const music = "https://music.youtube.com/watch?v=" + id;
const videoKey = "video-" + id;
const musicKey = "music-" + id;
const poster = "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
const cdn = "https://r1---sn-example.googlevideo.com/videoplayback?";
const combined = {mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', height: 360,
    url: cdn + "itag=18&one=%2F%2B&x&pair=a&pair=b", approxDurationMs: "61000"};
const picture = {mimeType: 'video/mp4; codecs="avc1.640028"', height: 1080,
    url: cdn + "itag=137", approxDurationMs: "61000"};
const sound = {mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, audioTrack: {audioIsDefault: true},
    url: cdn + "itag=140", approxDurationMs: "61000"};
const details = {videoId: id, title: '第 "一" 首 } {', author: "乐团", lengthSeconds: "61"};
const stream = {formats: [combined], adaptiveFormats: [picture, sound]};
const meta = (overrides = {}) => ({
    playabilityStatus: {status: "OK"}, videoDetails: details, streamingData: stream, ...overrides
});

function page(p = meta()) {
    return {path: "/watch", raw: "<script>var ytInitialPlayerResponse = " + JSON.stringify(p) +
        "; throw new Error('不得执行页面脚本');</script>", inspect(url, opts) {
            assert.equal(url.href, watch);
            assert.equal(opts.headers["User-Agent"], "Suichang/0.2.0");
        }};
}
// 即便测试 SDK 提供了主机的模拟登录状态，访客查询也只能使用公开页面。
const ask = (action, input, steps = []) => invoke("youtube", action, input, steps, input.guest ? signed : undefined);

test("公开分享形式均规范化为同一视频，音乐分享保留独立音频标识", async () => {
    const {manifest} = source("youtube");
    for (const capability of ["audio", "video", "guests", "search", "playlist", "art", "lyrics"])
        assert.ok(manifest.capabilities.includes(capability));
    assert.ok(manifest.capabilities.includes("login") && manifest.capabilities.includes("lists"));
    assert.equal(manifest.version, 5);
    assert.equal(manifest.extractorSession, "youtube-web");
    assert.equal(manifest.oauth, "google-youtube-readonly");
    assert.equal(manifest.extractor, "yt-dlp");
    for (const link of [watch, "分享（https://youtu.be/" + id + "?si=demo）。",
        "https://m.youtube.com/shorts/" + id, site + "live/" + id, site + "embed/" + id,
        "https://www.youtube-nocookie.com/embed/" + id, watch + "&amp;list=RD" + id,
        music, music + "&list=WL"]) {
        const audio = link.startsWith(music);
        const result = await ask("parse", {link, guest: true}, [page()]);
        const key = audio ? musicKey : videoKey;
        assert.equal(result.video, !audio);
        assert.equal(result.selectedKey, key);
        assert.equal(result.title, details.title);
        assert.deepEqual(result.items, [{key, link: audio ? music : watch, group: "",
            title: details.title, artist: details.author, cover: poster, duration: 61000}]);
        assert.ok(!JSON.stringify(result).includes("googlevideo.com"));
        assert.equal((await ask("art", {key})).url, poster);
    }
});

test("假域名、编号冲突和无明确曲目的私人队列不会触发请求", async () => {
    for (const link of ["https://youtube.com.attacker.invalid/watch?v=" + id,
        "https://youtube.com@attacker.invalid/watch?v=" + id, watch + "&v=" + other,
        "https://youtu.be/" + id + "?v=" + other, watch + "&v=%xx",
        site + "playlist?list=WL", site + "playlist?list=RD" + other,
        site + "playlist?list=../../escape", site + "watch?v=123"]) {
        await assert.rejects(ask("parse", {link}), /YouTube|混播|队列/);
    }
    await assert.rejects(ask("audio", {key: videoKey}), /不支持/);
    await assert.rejects(ask("video", {key: musicKey}), /不支持/);
});

const row = (videoId, title) => ({
    videoId, title: {runs: [{text: title}]}, thumbnail: {thumbnails: [{url: poster}]},
    lengthText: {simpleText: "1:01"}, ownerText: {runs: [{text: "乐团"}]},
    shortBylineText: {runs: [{text: "乐团"}]}, index: {simpleText: "1"},
    navigationEndpoint: {watchEndpoint: {videoId, playlistId: list}}
});
const initial = data => '<script>var ytInitialData = ' + JSON.stringify(data) + ';</script>';
const section = contents => ({sectionListRenderer: {contents: [{itemSectionRenderer: {contents}}]}});

test("第三方公开视频搜索去重、跳过直播，音乐关键词只切换结果用途", async () => {
    const entries = [{videoRenderer: row(id, "原曲")}, {videoRenderer: row(id, "重复")},
        {videoRenderer: {...row(other, "直播"), badges: [{metadataBadgeRenderer: {label: "LIVE_NOW"}}]}}];
    const raw = initial({contents: {twoColumnSearchResultsRenderer: {primaryContents: section(entries)}}});
    for (const [prefix, key] of [["", videoKey], ["音乐：", musicKey], ["music: ", musicKey]]) {
        const result = await ask("search", {query: prefix + "翻唱 & C++", guest: true}, [{
            path: "/results", raw, inspect(url) {
                assert.equal(url.host, "www.youtube.com");
                assert.equal(url.searchParams.get("search_query"), "翻唱 & C++");
                assert.equal(url.searchParams.get("sp"), "EgIQAQ==");
            }
        }]);
        assert.equal(result.video, key === videoKey);
        assert.deepEqual(result.items.map(t => [t.key, t.title, t.artist, t.duration]), [[key, "原曲", "乐团", 61000]]);
    }
});

function playlist(contents, total) {
    const metadataRows = [{}, {metadataParts: [{}, {text: {content: total + " videos"}}]}];
    const head = {pageTitle: "轻音乐", content: {pageHeaderViewModel: {metadata: {contentMetadataViewModel: {metadataRows}}}}};
    const tabRenderer = {content: section([{playlistVideoListRenderer: {contents}}])};
    const config = {INNERTUBE_API_KEY: "test_public_page_parameter", INNERTUBE_CLIENT_VERSION: "2.20260901.00.00"};
    const html = initial({header: {pageHeaderRenderer: head}, contents: {twoColumnBrowseResultsRenderer: {tabs: [{tabRenderer}]}}});
    return {path: "/playlist", raw: html + "<script>" + JSON.stringify(config) + "</script>",
        inspect(url) { assert.equal(url.searchParams.get("list"), list); }};
}

test("第三方歌单可匿名翻页，保留顺序及分享选项，过滤重复和下架条目", async () => {
    const first = {playlistVideoRenderer: row(other, "第一首")};
    const next = {continuationItemRenderer: {continuationEndpoint: {continuationCommand: {token: "next"}}}};
    const lockupViewModel = {contentType: "LOCKUP_CONTENT_TYPE_VIDEO", contentId: id,
        metadata: {lockupMetadataViewModel: {title: {content: "第二首"}}}};
    const continuationItems = [first, {lockupViewModel}, {playlistVideoRenderer: row("deleted-001", "[Deleted video]")}];
    const more = {path: "/youtubei/v1/browse", method: "POST", inspect(url, opts) {
        assert.equal(url.searchParams.get("key"), "test_public_page_parameter");
        assert.deepEqual(JSON.parse(opts.body), {context: {client: {clientName: "WEB", clientVersion: "2.20260901.00.00"}},
            continuation: "next"});
    }, data: {onResponseReceivedActions: [{appendContinuationItemsAction: {continuationItems}}]}};
    for (const [link, audio] of [[site + "playlist?list=" + list, false], [music + "&list=" + list, true]]) {
        const result = await ask("parse", {link, guest: true}, [playlist([first, next], 4), more]);
        assert.equal(result.video, !audio);
        assert.ok(result.playlist && result.expected === 4);
        assert.match(result.title, /轻音乐.*2 项/);
        assert.deepEqual(result.items.map(t => t.title), ["第一首", "第二首"]);
        assert.equal(result.selectedKey, audio ? musicKey : "video-" + other);
    }
    await assert.rejects(ask("parse", {link: watch + "&list=" + list}, [playlist([first], 1)]), /未包含/);
});

test("播放页要求登录时只补公开资料，制作不使用 oEmbed 或疑似受限的直连", async () => {
    const restricted = page(meta({videoDetails: undefined, playabilityStatus: {status: "LOGIN_REQUIRED"}}));
    const result = await ask("parse", {link: music}, [restricted, {
        path: "/oembed", data: {title: "公开作品", author_name: "作者"},
        inspect(url) { assert.equal(url.searchParams.get("url"), watch); }
    }]);
    assert.match(result.title, /要求登录.*专用网页登录.*本地文件/);
    assert.equal(result.items[0].artist, "作者");
    await assert.rejects(ask("audio", {key: musicKey}, [restricted]), /要求登录/);
    const missing = await ask("parse", {link: watch}, [page(meta({streamingData: {}}))]);
    assert.match(missing.title, /暂缺完整直连/);
    await assert.rejects(ask("parse", {link: watch},
        [page(meta({videoDetails: {...details, videoId: other}}))]), /编号.*不符/);
});

test("旧主机视频优先取带声 MP4，重新申请媒体时保留 URL 原始编码与独立音画地址", async () => {
    const full = await ask("video", {key: videoKey, duration: 61000}, [page()]);
    assert.equal(full.url, combined.url);
    assert.equal(full.format, "mp4");
    assert.ok(!full.audioUrl);
    assert.equal(full.headers.Referer, watch);
    assert.equal(full.chunkBytes, 4 * 1024 * 1024);
    const adaptiveFormats = [{...picture, height: 2160, url: cdn + "4k"},
        {...picture, mimeType: 'video/mp4; codecs="av01.0.05M.08"', url: cdn + "av1"},
        {...sound, audioTrack: {audioIsDefault: false}, bitrate: 192000, url: cdn + "dub"}, sound, picture];
    const separated = await ask("video", {key: videoKey, refresh: true, previousStatus: 403},
        [page(meta({streamingData: {adaptiveFormats}}))]);
    assert.deepEqual([separated.url, separated.audioUrl, separated.format], [picture.url, sound.url, "mp4"]);
    const song = await ask("audio", {key: musicKey}, [page(meta({streamingData: {adaptiveFormats}}))]);
    assert.deepEqual([song.url, song.format], [sound.url, "m4a"]);
    assert.ok(!song.audioUrl);
});

test("受限、受保护、预览、直播以及时长不足的音轨均不能进入制作", async () => {
    for (const [flags, reason] of [
        [{playabilityStatus: {status: "AGE_CHECK_REQUIRED"}}, /额外验证/],
        [{playabilityStatus: {status: "UNPLAYABLE"}}, /完整播放信息/],
        [{playabilityStatus: {status: "OK", isPreview: true}}, /预览/],
        [{videoDetails: {...details, isLive: true}}, /直播/],
        [{videoDetails: {...details, isPrivate: true}}, /完整播放信息/],
        [{streamingData: {...stream, licenseInfos: [{}]}}, /受保护/],
        [{streamingData: {...stream, adaptiveFormats: [{...sound, approxDurationMs: "20000"}]}}, /完整的 AAC/]
    ]) {
        await assert.rejects(ask("audio", {key: musicKey}, [page(meta(flags))]), reason);
    }
    // 选择时明明是 61 秒，播放页及媒体均被截成 20 秒也不能误当成整首。
    await assert.rejects(ask("audio", {key: musicKey, duration: 61000},
        [page(meta({videoDetails: {...details, lengthSeconds: "20"},
            streamingData: {adaptiveFormats: [{...sound, approxDurationMs: "20000"}]}}))]), /时长|完整的 AAC/);
});

test("限制媒体为 HTTPS 指定 CDN 与路径，拒绝用户信息、过期或需解签的地址", async () => {
    const invalid = ["https://googlevideo.com.evil.invalid/videoplayback?itag=18",
        "https://bad.invalid@r.googlevideo.com/videoplayback?itag=18", "https://r.googlevideo.com/media?itag=18",
        "http://r.googlevideo.com/videoplayback?itag=18", cdn + "expire=1000000000",
        cdn + "itag=18#anything", cdn + "a b"];
    const formats = [...invalid.map(url => ({...combined, url})), {...combined, signatureCipher: "not-playable"},
        {...combined, drmFamilies: ["protected"]}, {...combined, isPreview: true}];
    await assert.rejects(ask("video", {key: videoKey}, [page(meta({streamingData: {formats}}))]), /完整的 H.264/);
});

const captionUrl = site + "api/timedtext?v=" + id + "&lang=ja";
const tracks = [
    {baseUrl: captionUrl + "&kind=asr", languageCode: "ja", kind: "asr"},
    {baseUrl: captionUrl.replace(id, other), languageCode: "ja"},
    {baseUrl: captionUrl + "&v=" + other, languageCode: "ja"},
    {baseUrl: "https://other.invalid/api/timedtext?v=" + id, languageCode: "ja"}
];
function captionPage(useManual) {
    const captionTracks = useManual ? [...tracks, {baseUrl: captionUrl.replace("ja", "en"), languageCode: "en"},
        {baseUrl: captionUrl, languageCode: "ja"}] : tracks;
    return page(meta({captions: {playerCaptionsTracklistRenderer: {captionTracks}},
        microformat: {playerMicroformatRenderer: {defaultAudioLanguage: "ja"}}}));
}
const caption = raw => ({path: "/api/timedtext", raw, inspect(url) { assert.equal(url.href, captionUrl); }});

test("人工字幕选择原声语言，保留 JSON3 重叠行、XML 与 VTT 中真实起止时间", async () => {
    for (const [raw, main] of [
        [JSON.stringify({events: [{tStartMs: 1250, segs: [{utf8: "朝"}, {utf8: "日"}]},
            {tStartMs: 1250, segs: [{utf8: "同一时刻"}]}, {tStartMs: 60450, segs: [{utf8: "A & B"}]}]}),
            "[00:01.25]朝日\n[00:01.25]同一时刻\n[01:00.45]A & B"],
        ['<transcript><text start="1.25">朝日</text><text start="60.45">A &amp; B</text></transcript>',
            "[00:01.25]朝日\n[01:00.45]A & B"],
        ['<timedtext><body><p t="1250" d="251"><s>朝</s><s>日</s></p><p t="60450">A &amp; B</p></body></timedtext>',
            "[00:01.25]朝日<00:01.501>\n[01:00.45]A & B"],
        ["WEBVTT\n\n00:01.250 --> 00:03.000\n朝日\n\n00:01:00.450 --> 00:01:01.000\nA &amp; B",
            "[00:01.25]朝日<00:03.00>\n[01:00.45]A & B<01:01.00>"]
    ]) {
        const result = await ask("lyrics", {key: musicKey}, [captionPage(true), caption(raw)]);
        assert.deepEqual(result, {main, translation: ""});
    }
});

test("无轴或仅一行的人工字幕供宿主校准，不把错误页、外站、错曲或自动转写当歌词", async () => {
    for (const [raw, main] of [
        [null, ""], ["Forbidden", ""], ["<html><body>验证码</body></html>", ""], ["No lyrics available", ""],
        ["歌词文本\n没有时间轴", "歌词文本\n没有时间轴"],
        ['<text start="2">仅一句</text>', "[00:02.00]仅一句"],
        [JSON.stringify({events: [
            {tStartMs: 63000, dDurationMs: 1000, segs: [{utf8: "白", tOffsetMs: 0}, {utf8: "云", tOffsetMs: 330}]},
            {segs: [{utf8: "无轴"}]}, {tStartMs: 1000, segs: [{utf8: "保留顺序"}]}
        ]}), "[01:03.00]<01:03.00>白<01:03.33>云<01:04.00>\n无轴\n[00:01.00]保留顺序"]
    ]) {
        const steps = raw ? [captionPage(true), caption(raw)] : [captionPage(false)];
        assert.deepEqual(await ask("lyrics", {key: musicKey}, steps), {main, translation: ""});
    }
});

test("第三方库包装的 429 保留冷却与请求阶段，403 不尝试登录、翻页或重试", async () => {
    for (const [action, args, path] of [["search", {query: "乐团"}, "/results"],
        ["parse", {link: site + "playlist?list=" + list}, "/playlist"], ["video", {key: videoKey}, "/watch"]]) {
        const blocked = await ask(action, args, [{path, status: 429}]);
        assert.equal(blocked.cooldownSeconds, 90);
        assert.match(blocked.message, /(搜索|歌单|播放页).*429/);
        await assert.rejects(ask(action, args, [{path, status: 403}]), /未获授权.*403/);
    }
});

const owner = (action, input, steps = []) => invoke("youtube", action, input, steps, signed);

function readOnly(resource, data, params, status = 200) {
    return {path: "/youtube/v3/" + resource, auth: true, status, data, inspect(url, opts) {
        assert.equal(url.origin, "https://www.googleapis.com");
        assert.equal(opts.method, "GET");
        assert.deepEqual(Object.keys(opts.headers), ["Accept"]);
        assert.equal(opts.headers.Accept, "application/json");
        for (const [key, value] of Object.entries(params))
            assert.equal(url.searchParams.get(key), value, resource + "." + key);
    }};
}
const listInfo = {id: list, snippet: {title: "我的练唱"}, contentDetails: {itemCount: 4},
    status: {privacyStatus: "private"}};
const mine = (data, pageToken = null) => readOnly("playlists", data, {mine: "true", maxResults: "50", pageToken, id: null});
const hiddenList = {path: "/playlist", status: 403};
const cloudList = () => readOnly("playlists", {items: [listInfo]}, {id: list, mine: null});
const entry = videoId => ({snippet: {playlistId: list, resourceId: {kind: "youtube#video", videoId},
    title: "原歌单标题", videoOwnerChannelTitle: "原作者"}, contentDetails: {videoId}});
const cloudPage = (items, pageToken = null, nextPageToken = undefined) => readOnly("playlistItems",
    {items, nextPageToken}, {playlistId: list, maxResults: "50", pageToken});
const track = (videoId, title, duration) => ({id: videoId, snippet: {title, channelTitle: "作者 " + title},
    contentDetails: {duration}});
const cloudVideos = (ids, data) => readOnly("videos", {items: data}, {id: ids.join(","), part: "snippet,contentDetails"});

test("Google 只读账号歌单自动翻页，保留私人列表的音乐和视频入口，匿名与访客没有权限", async () => {
    const anonymous = await ask("lists", {});
    assert.ok(anonymous.login);
    await assert.rejects(owner("lists", {guest: true}), /主机/);
    const next = "page+:&=";
    const result = await owner("lists", {}, [
        mine({items: [listInfo], nextPageToken: next, pageInfo: {totalResults: 2}}),
        mine({items: [listInfo, {...listInfo, id: list + "2", snippet: {title: "第二张"}}]}, next)
    ]);
    assert.equal(result.expected, 2);
    assert.equal(result.partial, false);
    assert.equal(result.items.length, 2);
    assert.deepEqual(result.items[0], {key: list, title: "我的练唱", artist: "4 项 · 私人",
        link: "https://music.youtube.com/playlist?list=" + list, videoLink: site + "playlist?list=" + list});
    assert.doesNotMatch(JSON.stringify(result), /page\+|googleapis|Bearer|access_token/);
    await assert.rejects(owner("lists", {}, [mine({nextPageToken: "same"}), mine({nextPageToken: "same"}, "same")]),
        /分页失效/);
});

test("私人歌单按编号合并调序的授权资料，保留首个顺序、选曲、ISO 时长并过滤已删除条目", async () => {
    const deleted = entry("deleted-001");
    deleted.snippet.title = "Deleted video";
    for (const isMusic of [true, false]) {
        const link = (isMusic ? music : watch) + "&list=" + list;
        const result = await owner("parse", {link}, [hiddenList, cloudList(),
            cloudPage([entry(other), entry(id)], null, "next"), cloudPage([entry(other), deleted], "next"),
            cloudVideos([other, id, "deleted-001"], [track(id, "乙", "PT1M1.25S"), track(other, "甲", "PT1H2M3S")])]);
        assert.equal(result.video, !isMusic);
        assert.equal(result.selectedKey, isMusic ? musicKey : videoKey);
        assert.deepEqual(result.items.map(t => [t.title, t.artist, t.group, t.duration]),
            [["甲", "作者 甲", "我的练唱", 3723000], ["乙", "作者 乙", "我的练唱", 61250]]);
        assert.match(result.title, /已读取 2 项/);
    }
    const mismatch = entry(id);
    mismatch.snippet.resourceId.videoId = other;
    await assert.rejects(owner("parse", {link: watch + "&list=" + list},
        [hiddenList, cloudList(), cloudPage([mismatch])]), /与所选歌单不符/);
});

test("授权歌单按 50 首分批补充资料，避免遗漏跨页最后一首", async () => {
    const ids = Array.from({length: 51}, (_, i) => "demo" + String(i).padStart(7, "0"));
    const result = await owner("parse", {link: site + "playlist?list=" + list}, [hiddenList, cloudList(),
        cloudPage(ids.slice(0, 50).map(entry), null, "more"), cloudPage([entry(ids[50])], "more"),
        cloudVideos(ids.slice(0, 50), ids.slice(0, 50).map(v => track(v, v, "PT1M"))),
        cloudVideos(ids.slice(50), [track(ids[50], "最后一首", "PT31S")])]);
    assert.equal(result.items.length, 51);
    assert.equal(result.items[50].title, "最后一首");
    assert.equal(result.items[50].duration, 31000);
});

test("只读授权只补单曲资料，播放、字幕、封面和访客公开页面保持匿名", async () => {
    const restricted = page(meta({videoDetails: undefined, playabilityStatus: {status: "LOGIN_REQUIRED"}}));
    const selected = await owner("parse", {link: music}, [restricted, {path: "/oembed", status: 404},
        cloudVideos([id], [track(id, "练习曲", "PT61S")])]);
    assert.equal(selected.items[0].title, "练习曲");
    assert.equal(selected.items[0].duration, 61000);
    assert.match(selected.title, /只读授权不含播放/);
    await assert.rejects(owner("audio", {key: musicKey, canExtract: true}, [restricted]), /只读授权/);
    const publicResult = await owner("parse", {link: music, guest: true}, [
        restricted, {path: "/oembed", data: {title: "公共资料", author_name: "公众"}}]);
    assert.equal(publicResult.items[0].title, "公共资料");
    assert.equal((await owner("audio", {key: musicKey}, [page()])).url, sound.url);
    assert.equal((await owner("art", {key: musicKey})).url, poster);
    assert.equal((await owner("lyrics", {key: musicKey}, [captionPage(false)])).main, "");
});

test("账号过期、授权范围、Cloud 配置、配额与请求限流有不同处理，不暴露服务原文", async () => {
    const error = (status, reason) => readOnly("playlists",
        {error: {code: status, errors: [{reason}], message: "sensitive-response"}}, {mine: "true"}, status);
    for (const [status, reason, expected] of [[401, "authError", /授权已失效/],
        [403, "insufficientPermissions", /只读权限/]]) {
        const result = await owner("lists", {}, [error(status, reason)]);
        assert.equal(result.login, true);
        assert.match(result.message, expected);
        assert.doesNotMatch(result.message, /sensitive-response/);
    }
    for (const [reason, expected] of [["quotaExceeded", /配额已用尽/], ["accessNotConfigured", /Google Cloud/],
        ["playlistItemsNotAccessible", /无权读取/]]) {
        await assert.rejects(owner("lists", {}, [error(403, reason)]), e => expected.test(e.message) &&
            !e.message.includes("sensitive-response"));
    }
    for (const [status, reason] of [[429, ""], [403, "userRateLimitExceeded"]]) {
        const value = await owner("lists", {}, [error(status, reason)]);
        assert.equal(value.cooldownSeconds, 90);
        assert.match(value.message, /查询过于频繁/);
    }
});

test("已授权仍先尝试公开页面与 oEmbed，无须刷新失效的 Google 账号", async () => {
    const link = music + "&list=" + list;
    const open = playlist([{playlistVideoRenderer: row(id, "公开录音")}], 1);
    const current = await owner("parse", {link}, [open]);
    assert.equal(current.items[0].title, "公开录音");
    assert.equal(current.selectedKey, musicKey);
    const partial = playlist([{playlistVideoRenderer: row(other, "其他歌曲")}], 1);
    const recovered = await owner("parse", {link}, [partial, cloudList(), cloudPage([entry(id)]),
        cloudVideos([id], [track(id, "个人曲目", "PT61S")])]);
    assert.equal(recovered.selectedKey, musicKey);
    assert.equal(recovered.items[0].title, "个人曲目");
    const profile = await owner("parse", {link: watch}, [page(meta({videoDetails: undefined})),
        {path: "/oembed", data: {title: "公开标题", author_name: "乐队"}}]);
    assert.equal(profile.items[0].title, "公开标题");
    const expired = await owner("parse", {link}, [hiddenList,
        readOnly("playlists", {error: {code: 401}}, {id: list}, 401)]);
    assert.equal(expired.login, true);
    assert.match(expired.message, /授权已失效/);
    const wait = await owner("parse", {link}, [{path: "/playlist", status: 429}]);
    assert.equal(wait.cooldownSeconds, 90);
    await assert.rejects(owner("parse", {link, guest: true}, [hiddenList]), /未获授权/);
});

const engineInput = {key: videoKey, canExtract: true, duration: 61000};
const extractedAudio = {format_id: "140", ext: "m4a", acodec: "mp4a.40.2", vcodec: "none",
    protocol: "https", abr: 128, url: sound.url, has_drm: false, filesize: 960000};
const extractedVideo = {format_id: "137", ext: "mp4", acodec: "none", vcodec: "avc1.640028",
    protocol: "https", height: 1080, width: 1920, url: picture.url, tbr: 3000, has_drm: false,
    http_headers: {"User-Agent": "Public-Agent/1.0", Referer: watch, Cookie: "skip-me", Authorization: "skip-me"}};
const extractedFull = {...extractedVideo, format_id: "18", height: 360, acodec: "mp4a.40.2", url: combined.url};
const completed = (formats, extra = {}) => ({...engineInput, canExtract: false, extracted: {id, duration: 61,
    title: "模拟公开曲目", formats, ...extra}});

test("旧协议常规直连优先，公开播放页缺少兼容格式时只请求一次规范视频地址", async () => {
    const direct = await owner("video", engineInput, [page()]);
    assert.equal(direct.url, combined.url);
    const absent = page(meta({streamingData: {formats: [{signatureCipher: "opaque"}]}}));
    for (const action of ["video", "audio"]) {
        const args = {...engineInput, key: action === "video" ? videoKey : musicKey};
        for (const step of [absent, {path: "/watch", raw: "<html></html>"}, {path: "/watch", status: 503}]) {
            const request = await owner(action, args, [step]);
            assert.deepEqual(request, {extractor: "yt-dlp", url: watch});
        }
    }
    for (const flag of [{canExtract: false}, {guest: true}, {original: true}])
        await assert.rejects(owner("video", {...engineInput, ...flag}, [absent]), /完整的 H.264/);
});

test("平台拒绝时保留权限与限流提示，禁止提交到 yt-dlp", async () => {
    for (const [deny, reason] of [
        [{playabilityStatus: {status: "LOGIN_REQUIRED"}}, /要求登录/],
        [{playabilityStatus: {status: "UNPLAYABLE", reason: "Video not available in your country"}}, /地区/],
        [{playabilityStatus: {status: "AGE_CHECK_REQUIRED"}}, /年龄/],
        [{playabilityStatus: {status: "UNPLAYABLE", reason: "Members-only content"}}, /会员/],
        [{playabilityStatus: {status: "OK", isPreview: true}}, /预览/],
        [{streamingData: {drmFamilies: ["protected"]}}, /受保护/],
        [{videoDetails: {...details, isLive: true}}, /直播/],
        [{videoDetails: {...details, lengthSeconds: "15"}}, /时长/],
        [{videoDetails: {...details, videoId: other}}, /编号/]
    ]) await assert.rejects(ask("video", engineInput, [page(meta(deny))]), reason);
    for (const status of [401, 403, 404])
        await assert.rejects(ask("video", engineInput, [{path: "/watch", status}]), new RegExp(String(status)));
    assert.equal((await ask("video", engineInput, [{path: "/watch", status: 429}])).cooldownSeconds, 90);
    await assert.rejects(ask("video", engineInput, [{path: "/watch", raw: "unusual traffic"}]), /额外验证/);
});

test("yt-dlp 二阶段接受独立 AAC、H.264 音画和完整 MP4，保持编码与限定请求头", async () => {
    const result = await owner("video", completed([extractedFull, extractedVideo, extractedAudio]));
    assert.equal(result.url, picture.url);
    assert.equal(result.audioUrl, sound.url);
    assert.deepEqual(result.headers, {"User-Agent": "Public-Agent/1.0", Referer: watch});
    assert.equal(result.chunkBytes, 4 * 1024 * 1024);
    assert.equal(result.format, "mp4");
    assert.doesNotMatch(JSON.stringify(result), /skip-me|Cookie|Authorization/);
    const full = await owner("video", completed([extractedFull]));
    assert.equal(full.url, combined.url);
    assert.ok(!full.audioUrl);
    const song = await owner("audio", {...completed([extractedAudio, extractedFull]), key: musicKey});
    assert.deepEqual([song.url, song.format], [sound.url, "m4a"]);
    const conflicting = {...extractedAudio, http_headers: {"User-Agent": "Other-Agent/2.0"}};
    const safe = await owner("video", completed([extractedFull, extractedVideo, conflicting]));
    assert.equal(safe.url, combined.url);
    assert.ok(!safe.audioUrl);
});

test("yt-dlp 返回的编号、时长与访问条件必须匹配原曲，不能再次请求引擎", async () => {
    for (const [extra, expected] of [[{id: other}, /编号/], [{duration: 20}, /时长/], [{duration: null}, /时长/],
        [{is_preview: true}, /完整公开媒体/], [{is_upcoming: true}, /完整公开媒体/],
        [{has_drm: true}, /完整公开媒体/], [{availability: "needs_auth"}, /完整公开媒体/],
        [{is_live: true}, /完整公开媒体/]]) {
        await assert.rejects(ask("video", completed([extractedFull], extra)), expected);
    }
    for (const bad of [{canExtract: true}, {original: true}, {guest: true}])
        await assert.rejects(owner("video", {...completed([extractedFull]), ...bad}), /请求不符/);
});

test("yt-dlp 过滤分片、过期、跨域、受保护、未知编码与超限媒体，拒绝无声视频", async () => {
    const invalid = [
        {url: "https://r.googlevideo.com.invalid/videoplayback?itag=18"},
        {url: "https://attacker.invalid@r.googlevideo.com/videoplayback?itag=18"},
        {url: "http://r.googlevideo.com/videoplayback?itag=18"}, {url: cdn + "range=0-8191"},
        {url: cdn + "itag=18&sq=2"}, {url: cdn + "expire=1000000000"},
        {protocol: "m3u8_native"}, {has_drm: true}, {has_drm: "maybe"}, {is_preview: true},
        {ext: "webm"}, {vcodec: "vp9"}, {height: 2160}, {acodec: "opus"}, {filesize: 3 * 1024 ** 3}
    ];
    const formats = invalid.map(change => ({...extractedFull, ...change}));
    await assert.rejects(ask("video", completed([...formats, extractedVideo])), /H.264/);
    await assert.rejects(ask("audio", {...completed([extractedFull, {...extractedAudio, has_drm: true}]),
        key: musicKey}), /AAC/);
    const final = await ask("video", completed([...formats, extractedFull]));
    assert.equal(final.url, combined.url);
});

const webInput = {...engineInput, canExtractSession: true};
const ordinaryLogin = {status: "LOGIN_REQUIRED", reason: "Please sign in"};
const signInPage = page(meta({playabilityStatus: ordinaryLogin, streamingData: {}}));

test("视频与 Music 仅普通登录请求可转交宿主查验专用授权，且与 Google 只读授权独立", async () => {
    for (const [action, key] of [["audio", musicKey], ["video", videoKey]]) {
        const input = {...webInput, key};
        for (const run of [ask, owner]) {
            const plan = await run(action, input, [signInPage]);
            assert.deepEqual(plan, {extractor: "yt-dlp", url: watch, useSession: true});
            const anonymous = await run(action, input, [page(meta({streamingData: {}}))]);
            assert.deepEqual(anonymous, {extractor: "yt-dlp", url: watch});
            const direct = await run(action, input, [page()]);
            assert.equal(direct.url, action === "audio" ? sound.url : combined.url);
            assert.ok(!("useSession" in direct));
        }
        for (const flags of [{guest: true}, {original: true}, {canExtractSession: false}, {canExtract: false}])
            await assert.rejects(owner(action, {...input, ...flags}, [signInPage]), /要求登录/);
    }
    const info = await owner("parse", {link: watch, guest: true}, [signInPage]);
    assert.doesNotMatch(info.title, /专用网页/);
    assert.deepEqual(await owner("lyrics", {...webInput, key: musicKey}, [signInPage]),
        {main: "", translation: ""});
});

test("LOGIN_REQUIRED 伴随验证或内容限制时不得申请专用会话，含嵌套错误提示", async () => {
    const nested = {playerErrorMessageRenderer: {
        subreason: {runs: [{text: "Sign in to confirm "}, {text: "you’re not a bot"}]}
    }};
    for (const [reason, expected] of [
        ["验证码", /额外验证/], ["Please verify your identity", /额外验证/],
        ["Confirm your age", /年龄/], ["Members-only content", /会员/], ["Purchase required", /购买/],
        ["This video is private", /私人/], ["This is not available in your country", /地区/],
        ["Preview only", /受保护/], ["DRM", /受保护/], ["Copyright restriction", /限制/],
        ["This content isn’t available", /限制/], ["版权方已限制此内容", /限制/], ["Payment required", /会员/]
    ]) await assert.rejects(owner("video", webInput, [page(meta({playabilityStatus: {...ordinaryLogin, reason}}))]), expected);
    for (const [extra, expected] of [
        [{playabilityStatus: {...ordinaryLogin, errorScreen: nested}}, /额外验证/],
        [{playabilityStatus: {...ordinaryLogin, messages: [{simpleText: "人机验证"}]}}, /额外验证/],
        [{playabilityStatus: {...ordinaryLogin, isPreview: true}}, /受保护/],
        [{videoDetails: {...details, isPrivate: true}}, /私人/],
        [{videoDetails: {...details, isUpcoming: true}}, /直播/],
        [{streamingData: {adaptiveFormats: [{...sound, has_drm: true}]}}, /受保护/],
        [{videoDetails: {...details, lengthSeconds: "13"}}, /时长/],
        [{videoDetails: {...details, videoId: other}}, /编号/]
    ]) await assert.rejects(ask("audio", {...webInput, key: musicKey},
        [page(meta({playabilityStatus: ordinaryLogin, ...extra}))]), expected);
});

// 按宿主 ExtractedFormats.forScript 约定，先移除真实网址、外部格式编号和请求头，保留槽位。
const slots = formats => formats.map(({url, http_headers, format_id, ...fields}, slot) => ({slot, ...fields}));
const webResult = (formats, extra = {}) => ({key: videoKey, duration: 61000, canExtract: false, canExtractSession: true,
    extracted: {id, duration: 61, privateSession: true, formats: slots(formats), ...extra}});

const videoCodecs = ["avc", "vp9", "av1", "webm", "opus"];
const uhd = {...extractedVideo, format_id: "313", url: cdn + "itag=313", ext: "webm",
    width: 3840, height: 2160, vcodec: "vp9", dynamic_range: "SDR"};
const opus = {...extractedAudio, format_id: "251", url: cdn + "itag=251", ext: "webm",
    acodec: "opus", abr: 256, audio_channels: 2};

test("新版主机保留播放页的高清分轨再匿名查询，不让低清混流或账号状态决定画质", async () => {
    for (const run of [ask, owner]) {
        const input = {...webInput, videoCodecs};
        const plan = await run("video", input, [page()]);
        assert.deepEqual([plan.extractor, plan.url, plan.fallbackHeight], ["yt-dlp", watch, 1080]);
        assert.deepEqual([plan.fallback.url, plan.fallback.audioUrl], [picture.url, sound.url]);
        assert.ok(!plan.useSession);
        const onlyMuxed = page(meta({streamingData: {formats: [combined], adaptiveFormats: [picture]}}));
        const low = await run("video", input, [onlyMuxed]);
        assert.equal(low.fallbackHeight, 360);
        assert.equal(low.fallback.url, combined.url);
        assert.ok(!low.fallback.audioUrl);
        const direct = await run("video", {...input, canExtract: false}, [page()]);
        assert.deepEqual(direct, plan.fallback);
        const song = await run("audio", {...input, key: musicKey}, [page()]);
        assert.equal(song.url, sound.url);
        assert.ok(!song.extractor);
    }
    assert.deepEqual(await ask("video", {...engineInput, videoCodecs}, [signInPage]),
        {extractor: "yt-dlp", url: watch});
    assert.deepEqual(await ask("video", {...webInput, videoCodecs}, [signInPage]),
        {extractor: "yt-dlp", url: watch, useSession: true});
    const restricted = page(meta({playabilityStatus: {...ordinaryLogin, reason: "Members-only video"}}));
    await assert.rejects(ask("video", {...webInput, videoCodecs}, [restricted]), /会员/);
});

test("新版主机按可处理的最高分辨率选轨，横竖屏均可用，专用会话只交付槽位", async () => {
    for (const high of [uhd, {...uhd, width: 2160, height: 3840, vcodec: "vp09.00.51.08"},
        {...uhd, ext: "mp4", vcodec: "av01.0.12M.08"}]) {
        const rows = [extractedFull, extractedVideo, high, opus, extractedAudio];
        const publicPlan = await ask("video", {...completed(rows), videoCodecs, fallbackHeight: 1080});
        assert.deepEqual([publicPlan.url, publicPlan.audioUrl, publicPlan.format], [high.url, sound.url, "mp4"]);
        const privatePlan = await owner("video", {...webResult(rows), videoCodecs});
        assert.deepEqual(privatePlan, {slot: 2, audioSlot: 4, format: "mp4", chunkBytes: 4194304});
    }
    const avcTie = [extractedAudio, {...uhd, width: 1920, height: 1080, tbr: 7000}, extractedVideo];
    assert.equal((await ask("video", {...completed(avcTie), videoCodecs})).url, picture.url);
    const split = await ask("video", {...completed([uhd, opus]), videoCodecs});
    assert.equal(split.audioUrl, opus.url);
    await assert.rejects(ask("audio", {...completed([opus]), key: musicKey, videoCodecs}), /AAC/);
});

test("不接受未声明的编码、不能直通的混流、HDR、多声道 Opus 或超出 4K 的分轨", async () => {
    for (const [high, audio, support] of [
        [uhd, extractedAudio, ["avc", "webm"]], [uhd, extractedAudio, ["avc", "vp9"]],
        [uhd, opus, ["avc", "webm", "vp9"]], [uhd, {...opus, audio_channels: 6}, videoCodecs],
        ...[{vcodec: "vp9.2"}, {vcodec: "av01.0.12M.10"}, {dynamic_range: "HDR10"},
            {width: 7680, height: 4320}, {acodec: "opus"}, {ext: "mp4", acodec: "mp4a.40.2"}]
            .map(flags => [{...uhd, ...flags}, extractedAudio, videoCodecs])
    ]) {
        const legacy = await ask("video", {...completed([high, audio, extractedFull]), videoCodecs: support});
        assert.equal(legacy.url, combined.url);
    }
});

test("仅当前请求的完整公开直连可回退，访问限制与错误编号始终失败", async () => {
    for (const formats of [[extractedFull], [uhd], [extractedAudio],
        [{...uhd, width: 1920, height: 1080}, extractedAudio]]) {
        const result = await ask("video", {...completed(formats), videoCodecs, fallbackHeight: 1080});
        assert.deepEqual(result, {useFallback: true});
    }
    for (const extra of [{id: other}, {duration: 10}, {has_drm: true}, {is_preview: true},
        {availability: "private"}, {availability: "needs_auth"}]) {
        await assert.rejects(ask("video", {...completed([extractedFull], extra), videoCodecs, fallbackHeight: 1080}),
            /编号|时长|完整公开媒体/);
    }
    await assert.rejects(ask("video", {...completed([{...uhd, has_drm: true}]), videoCodecs, fallbackHeight: 1080}),
        /本机能完整播放/);
    const noFallback = await ask("video", {...webResult([extractedFull]), videoCodecs, fallbackHeight: 1080});
    assert.equal(noFallback.slot, 0);
});

test("专用会话返回下标，保留首槽、1080p 分轨、音画一体及 Music 最佳音轨", async () => {
    const formats = [extractedAudio, extractedFull, extractedVideo, {...extractedVideo, height: 2160}];
    const video = await ask("video", webResult(formats));
    assert.deepEqual(video, {slot: 2, audioSlot: 0, format: "mp4", chunkBytes: 4194304});
    const muxed = await owner("video", webResult([extractedFull]));
    assert.deepEqual(muxed, {slot: 0, format: "mp4", chunkBytes: 4194304});
    const best = await ask("audio", {...webResult([...formats, {...extractedAudio, abr: 192}]), key: musicKey});
    assert.deepEqual(best, {slot: 4, format: "m4a", chunkBytes: 4194304});
    for (const value of [video, muxed, best]) assert.doesNotMatch(JSON.stringify(value),
        /https|googlevideo|header|cookie|authorization|referer|url|agent|skip-me/i);
});

test("拒绝在公开结果中夹带槽位、专用结果中泄露地址或头、错误编号和不受信任的二次输入", async () => {
    const clean = webResult([extractedFull]);
    for (const flags of [{guest: true}, {original: true}, {canExtract: true}, {canExtractSession: false},
        {canExtractSession: undefined}])
        await assert.rejects(ask("video", {...clean, ...flags}), /请求不符|授权/);
    await assert.rejects(ask("video", completed([{...extractedFull, slot: 0}])), /格式列表/);
    for (const flag of [{slot: -1}, {slot: "0"}, {slot: 1}, {url: combined.url}, {audioUrl: sound.url},
        {http_headers: {"User-Agent": "invalid"}}, {headers: {}}, {cookie: "invalid"}]) {
        const row = {...clean.extracted.formats[0], ...flag};
        await assert.rejects(ask("video", webResult([], {formats: [row]})), /格式列表/);
    }
    for (const flag of [{privateSession: "true"}, {url: combined.url}, {cookies: {}}, {http_headers: {}},
        {formats: [null]}, {formats: Array(161).fill({})}]) {
        await assert.rejects(ask("video", webResult([extractedFull], flag)), /格式列表/);
    }
    for (const extra of [{id: other}, {duration: 13}, {age_limit: 18}, {availability: "premium_only"},
        {live_status: "post_live"}, {has_drm: true}, {is_preview: true}])
        await assert.rejects(ask("video", webResult([extractedFull], extra)), /编号|时长|完整公开媒体/);
    const changes = [{fragments: [{}]}, {has_drm: true}, {is_preview: true}, {height: 2160}, {vcodec: "vp9"},
        {protocol: "http"}, {acodec: "opus"}, {filesize: 3 * 1024 ** 3}, {approxDurationMs: 5000}];
    await assert.rejects(ask("video", webResult(changes.map(change => ({...extractedFull, ...change})))), /H.264/);
    await assert.rejects(ask("audio", {...webResult([extractedFull]), key: musicKey}), /AAC/);
});
