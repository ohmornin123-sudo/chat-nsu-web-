module.exports = async function handler(req, res) {
  try {
    const parsedUrl = new URL(req.url, "https://localhost");
    const rawPathParam = req.query?.__path;
    let targetPath = Array.isArray(rawPathParam)
      ? rawPathParam.join("/")
      : (rawPathParam || "");

    if (!targetPath) {
      targetPath = parsedUrl.pathname.replace(/^\/api\/gemini\/?/, "");
    }
    targetPath = targetPath.replace(/^\/+/, "");

    if (!targetPath.startsWith("v1beta/")) {
      return res.status(400).json({ error: "Only Gemini v1beta endpoints are allowed." });
    }

    const forwardParams = new URLSearchParams(parsedUrl.searchParams);
    forwardParams.delete("__path");
    forwardParams.delete("path");
    const qs = forwardParams.toString();
    const upstreamUrl = `https://generativelanguage.googleapis.com/${targetPath}${qs ? `?${qs}` : ""}`;

    const headers = {};
    if (req.headers["content-type"]) {
      headers["content-type"] = req.headers["content-type"];
    } else if (req.method !== "GET" && req.method !== "HEAD") {
      headers["content-type"] = "application/json";
    }
    if (req.headers["x-goog-api-key"]) {
      headers["x-goog-api-key"] = req.headers["x-goog-api-key"];
    }

    let body;
    if (req.method !== "GET" && req.method !== "HEAD" && req.body !== undefined && req.body !== null) {
      body = typeof req.body === "string" || Buffer.isBuffer(req.body)
        ? req.body
        : JSON.stringify(req.body);
    }

    const upstream = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body,
    });

    res.status(upstream.status);
    res.setHeader("x-proxy-region", process.env.VERCEL_REGION || "unknown");
    const contentType = upstream.headers.get("content-type");
    if (contentType) {
      res.setHeader("content-type", contentType);
    }

    if (upstream.body && contentType && contentType.includes("text/event-stream")) {
      res.setHeader("cache-control", "no-cache");
      for await (const chunk of upstream.body) {
        res.write(chunk);
      }
      return res.end();
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (err) {
    return res.status(502).json({
      error: "Gemini proxy upstream error",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
