import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const codecs = {
    base64(bytes) {
        assert.ok(bytes.length <= 4 << 20);
        return Buffer.from(bytes).toString("base64");
    },
    bytes(text) {
        assert.ok(text.length <= 6291456);
        const data = Buffer.from(text, "base64");
        assert.equal(data.toString("base64").replace(/=+$/, ""), text.replace(/=+$/, ""));
        return new Uint8Array(data);
    }
};

// Only execute the trusted, checked-in sources. This harness exercises their public entry points.
// Do not pass network functions, files, application preferences or a real account to a plugin.
export function source(id, observeEapi) {
    assert.match(id, /^[a-z0-9_-]+$/);
    const directory = new URL("../sources/" + id + "/", import.meta.url);
    const manifest = JSON.parse(readFileSync(new URL("manifest.json", directory), "utf8"));
    const upstream = existsSync(new URL("upstream.mjs", directory))
        ? readFileSync(new URL("vendor.js", directory), "utf8") : "";
    const script = upstream + readFileSync(new URL("main.js", directory), "utf8");
    const context = Object.create(null);
    const runtime = runInNewContext(script + "\n;({run,decoder:typeof decoder==='function'?decoder:null})",
        context, {filename: id + "/main.js", contextCodeGeneration: {strings: false, wasm: false}});
    // Observe the fields passed to the real, bundled serializer before its request is encoded.
    // The observer is test-only. It sees the synthetic parameters, never an account or session.
    if (id === "netease" && observeEapi) {
        const vendor = context.NetEaseVendor;
        context.NetEaseVendor = {...vendor, eapi(route, fields) {
            const encoded = vendor.eapi(route, fields);
            observeEapi({route, fields, params: encoded.params});
            return encoded;
        }};
    }
    assert.equal(typeof runtime.run, "function");
    assert.equal(!!runtime.decoder, manifest.capabilities.includes("decode"));
    return {manifest, ...runtime};
}

function official(raw, manifest) {
    const url = new URL(raw);
    assert.equal(url.protocol, "https:");
    assert.equal(url.username + url.password + url.port, "");
    assert.ok(manifest.domains.some(d => url.hostname === d || url.hostname.endsWith("." + d)),
        "Domain missing in " + manifest.id + " manifest: " + url.hostname);
    return url;
}

// A synthetic account can only expose the four public SDK fields. There are no Cookie values.
export const signed = Object.freeze({loggedIn: true, uid: "12345", hash: 5381, keys: []});

/**
 * Exercise run() with ordered recorded responses. Any missing, accidental or mismatched request
 * fails the test even if the plugin catches the mock error and continues with a fallback.
 */
export async function invoke(id, action, input, steps = [], account = {loggedIn: false, uid: "", hash: 0, keys: []}) {
    let encoded;
    const plugin = source(id, steps.some(step => step.inspectFields) ? payload => { encoded = payload; } : null);
    const failures = [];
    let requests = 0;
    const sdk = {
        account, ...codecs,
        async request(options) {
            const step = steps[requests++];
            try {
                assert.ok(requests <= 24 && step, "Unexpected SDK request " + options.url);
                assert.ok(JSON.stringify(options).length <= 262144);
                const url = official(options.url, plugin.manifest);
                assert.equal(url.pathname, step.path);
                assert.equal(options.method, step.method ?? "GET");
                assert.equal(!!options.redirectOnly, !!step.redirect);
                assert.equal(options.auth, step.auth ?? false);
                assert.equal(typeof (options.body ?? ""), "string");
                // OAuth 密钥只属于宿主。校验插件请求授权的范围，不把任何令牌交给脚本。
                if (plugin.manifest.oauth === "google-youtube-readonly") {
                    const api = url.host === "www.googleapis.com";
                    assert.equal(options.auth, api);
                    if (api) {
                        assert.ok(account.loggedIn && !input.guest && ["lists", "parse"].includes(action));
                        assert.equal(options.method, "GET");
                        assert.equal(options.body ?? "", "");
                        assert.equal(options.redirectOnly ?? false, false);
                        assert.match(url.pathname, /^\/youtube\/v3\/(channels|playlists|playlistItems|videos)$/);
                        for (const key of url.searchParams.keys()) {
                            assert.ok(["part", "fields", "mine", "id", "playlistId", "maxResults", "pageToken"].includes(key));
                        }
                    }
                }
                for (const [key, value] of Object.entries(options.headers || {})) {
                    assert.match(key, /^(Referer|Origin|Content-Type|User-Agent|Accept|Accept-Language)$/i);
                    assert.ok(value.length <= 2048);
                    if (/^(Referer|Origin)$/i.test(key)) official(value, plugin.manifest);
                }
                if (step.inspectFields) {
                    assert.equal(encoded?.route, url.pathname.replace(/^\/eapi\//, "/api/"));
                    assert.ok(encoded.params && new URLSearchParams(options.body).get("params") === encoded.params);
                    step.inspectFields(encoded.fields);
                }
                encoded = undefined;
                step.inspect?.(url, options);
                if (step.failure) throw step.failure;
                return {
                    status: step.status ?? 200,
                    sessionIssued: step.sessionIssued === true,
                    url: step.redirect || options.url,
                    text: step.raw ?? JSON.stringify(step.data || {})
                };
            } catch (error) {
                if (error !== step?.failure) failures.push(error);
                throw error;
            }
        }
    };
    let result;
    try {
        result = await plugin.run(action, input, sdk);
    } finally {
        if (failures.length) throw failures[0];
        assert.equal(requests, steps.length, "Unused SDK responses");
    }
    const json = JSON.stringify(result);
    assert.ok(json.length <= 8388608);
    const value = JSON.parse(json);
    if (value.cooldownSeconds !== undefined) {
        assert.ok(Number.isSafeInteger(value.cooldownSeconds) && value.cooldownSeconds >= 1 && value.cooldownSeconds <= 3600);
        assert.ok(value.message && !value.url && !value.login && !value.refused);
    } else if (value.login || value.refused) {
        assert.ok(value.message && !value.url);
    } else if (value.extractor !== undefined) {
        assert.equal(value.extractor, plugin.manifest.extractor);
        assert.equal(value.extractor, "yt-dlp");
        assert.ok(["audio", "video"].includes(action) && input.canExtract === true);
        assert.ok(!input.guest && !input.original && !("extracted" in input));
        if ("useSession" in value) {
            assert.equal(value.useSession, true);
            assert.equal(input.canExtractSession, true);
            assert.equal(plugin.manifest.extractorSession, "youtube-web");
            assert.deepEqual(Object.keys(value).sort(), ["extractor", "url", "useSession"]);
        } else if ("fallback" in value) {
            assert.equal(action, "video");
            assert.ok(Array.isArray(input.videoCodecs));
            assert.deepEqual(Object.keys(value).sort(), ["extractor", "fallback", "fallbackHeight", "url"]);
            assert.ok(Number.isInteger(value.fallbackHeight) && value.fallbackHeight > 0 && value.fallbackHeight <= 2160);
            const direct = value.fallback;
            assert.ok(Object.keys(direct).every(key => ["url", "audioUrl", "headers", "format", "chunkBytes"].includes(key)));
            assert.equal(direct.format, "mp4");
            assert.equal(direct.chunkBytes, 4194304);
            assert.deepEqual(Object.keys(direct.headers).sort(), ["Referer", "User-Agent"]);
            assert.equal(direct.headers.Referer, value.url);
            for (const target of [direct.url, ...(direct.audioUrl ? [direct.audioUrl] : [])]) {
                assert.ok(official(target, plugin.manifest).hostname.endsWith(".googlevideo.com"));
            }
        } else assert.deepEqual(Object.keys(value).sort(), ["extractor", "url"]);
        assert.match(value.url, /^https:\/\/www\.youtube\.com\/watch\?v=[a-zA-Z0-9_-]{11}$/);
    } else if ("useFallback" in value) {
        assert.deepEqual(value, {useFallback: true});
        assert.equal(action, "video");
        assert.ok(Array.isArray(input.videoCodecs) && input.canExtract === false && input.extracted);
        assert.ok(!input.extracted.privateSession && !input.guest && !input.original);
        assert.ok(Number.isInteger(input.fallbackHeight) && input.fallbackHeight > 0 && input.fallbackHeight <= 2160);
    } else if (input.extracted?.privateSession || "slot" in value || "audioSlot" in value) {
        assert.equal(plugin.manifest.extractorSession, "youtube-web");
        assert.ok(["audio", "video"].includes(action) && input.canExtract === false);
        assert.ok(input.extracted?.privateSession === true && input.canExtractSession === true);
        assert.ok(!input.guest && !input.original);
        assert.equal(value.format, action === "audio" ? "m4a" : "mp4");
        assert.equal(value.chunkBytes, 4194304);
        const slots = "audioSlot" in value ? ["slot", "audioSlot"] : ["slot"];
        assert.deepEqual(Object.keys(value).sort(), [...slots, "format", "chunkBytes"].sort());
        for (const key of slots) {
            assert.ok(Number.isSafeInteger(value[key]));
            assert.equal(input.extracted.formats[value[key]]?.slot, value[key]);
        }
        if ("audioSlot" in value) assert.ok(action === "video" && value.audioSlot !== value.slot);
    } else if (action === "parse" || action === "search") {
        assert.equal(typeof value.video, "boolean");
        assert.ok(value.items.length >= 1 && value.items.length <= 10000);
        const ids = new Set(value.items.map(row => row.key));
        assert.equal(ids.size, value.items.length);
        if (value.selectedKey) assert.ok(ids.has(value.selectedKey));
        for (const row of value.items) {
            assert.ok(row.title && row.key && row.key.length <= 512);
            assert.equal(typeof row.artist, "string");
            assert.ok(Number.isSafeInteger(row.duration) && row.duration >= 0);
            if (row.cover) official(row.cover, plugin.manifest);
        }
    } else if (action === "lyrics") {
        assert.equal(typeof value.main, "string");
        assert.equal(typeof value.translation, "string");
    } else if (["audio", "art", "video", "backing"].includes(action)) {
        if (value.base64) {
            assert.ok(value.base64.length <= 4194304 && !value.url);
        } else {
            if ("variant" in value) {
                assert.equal(action, "audio");
                assert.match(value.variant, /^[a-zA-Z0-9_-]{1,24}$/);
            }
            const {url, urls = [], segments = [], audioUrl} = value;
            assert.ok(url && urls.length <= 12 && segments.length <= 127);
            if (plugin.manifest.oauth && action !== "art") {
                assert.deepEqual(Object.keys(value.headers).sort(), ["Referer", "User-Agent"]);
                assert.ok(!value.auth);
                assert.equal(official(value.headers.Referer, plugin.manifest).host, "www.youtube.com");
                assert.match(value.headers["User-Agent"], /^[\x20-\x7e]{1,2047}$/);
            }
            for (const target of [url, ...urls, ...segments, ...(audioUrl ? [audioUrl] : [])]) {
                official(target, plugin.manifest);
            }
        }
    }
    return value;
}

/** Model bounded seek access to this single buffer. No request method is available during decoding. */
export function probe(id, data, tag = "auto") {
    let inspected = 0;
    return source(id).decoder(tag, data.length, {
        ...codecs,
        read(start, count) {
            inspected += count;
            assert.ok(start >= 0 && count >= 0 && count <= 2 << 20 && inspected <= 32 << 20);
            assert.ok(start + count <= data.length);
            assert.ok(start + count <= 16 << 20 || start >= data.length - (16 << 20));
            return new Uint8Array(data.subarray(start, start + count));
        }
    });
}
