// The build prepends the shared decode/combine functions and appends the offline shell.
const error = (status) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });
const LIMIT_BYTES = 8 * 1024 * 1024;
const encode = new TextEncoder();
async function exchange(request, bucket) {
  // A private gateway must remove caller-provided identity headers and set its own.
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return error(401);
  const origin = request.headers.get("Origin");
  if (request.method !== "POST") return error(405);
  if (
    (origin && origin !== new URL(request.url).origin) ||
    request.headers.get("X-FM-LP") !== "escutas" ||
    request.headers.get("Sec-Fetch-Site") === "cross-site"
  )
    return error(403);
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim() !==
    "application/json"
  )
    return error(415);
  if (!bucket) return error(503);
  if (+request.headers.get("content-length") > LIMIT_BYTES) return error(413);
  let incoming;
  try {
    const text = await request.text();
    if (encode.encode(text).length > LIMIT_BYTES) return error(413);
    const json = JSON.parse(text);
    if (json?.fmStats !== 1) return error(400);
    incoming = decode(json);
  } catch {
    return error(400);
  }
  const key = "escutas/v1/" + encodeURIComponent(user) + ".json";
  // Conditional writes protect concurrent first connections and read/modify/write cycles.
  for (let i = 0; i < 6; i++) {
    const saved = await bucket.get(key);
    const old = saved ? await saved.text() : null;
    const events = combine(old ? decode(JSON.parse(old)) : [], incoming);
    const merged = JSON.stringify({ fmStats: 1, events });
    if (merged !== old && events.length) {
      if (encode.encode(merged).length > LIMIT_BYTES) return error(413);
      const result = await bucket.put(key, merged, {
        onlyIf: saved ? { etagMatches: saved.etag } : { etagDoesNotMatch: "*" },
        httpMetadata: { contentType: "application/json" },
      });
      if (!result) continue;
    }
    return new Response(merged, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  return error(409);
}
function unpack(src) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(src);
  const binary = atob(src),
    bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/escutas") {
      try {
        return await exchange(request, env.BUCKET);
      } catch {
        return error(503);
      }
    }
    if (!["GET", "HEAD"].includes(request.method)) return error(405);
    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    const asset = assets[file];
    if (!asset) return error(404);
    const headers = {
      "Content-Type": asset[0],
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    };
    if (file === "/sw.js") headers["Service-Worker-Allowed"] = "/";
    let body = unpack(asset[1]),
      status = 200;
    if (file.endsWith(".mp3")) {
      headers["Accept-Ranges"] = "bytes";
      const range = /^bytes=(\d*)-(\d*)$/.exec(
        request.headers.get("range") || "",
      );
      if (range && (range[1] || range[2])) {
        const total = body.length,
          start = range[1] ? +range[1] : Math.max(0, total - Number(range[2])),
          end =
            range[1] && range[2] ? Math.min(total - 1, +range[2]) : total - 1;
        if (end < start || start >= total)
          return new Response(null, {
            status: 416,
            headers: { "Content-Range": "bytes */" + total },
          });
        headers["Content-Range"] = "bytes " + start + "-" + end + "/" + total;
        body = body.subarray(start, end + 1);
        status = 206;
      }
    }
    headers["Content-Length"] = String(body.byteLength);
    return new Response(request.method === "HEAD" ? null : body, {
      headers,
      status,
    });
  },
};
