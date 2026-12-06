const ALLOWED_GEMINI_PATH_RE =
  /^v1beta\/models\/[a-zA-Z0-9._-]+:(generateContent|streamGenerateContent|embedContent)$/;

module.exports = async function handler(req, res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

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

    if (
      targetPath.includes("..") ||
      targetPath.includes("\\") ||
      !ALLOWED_GEMINI_PATH_RE.test(targetPath)
    ) {
      return res.status(400).json({ error: "Disallowed Gemini endpoint path." });
    }

    const forwardParams = new URLSearchParams(parsedUrl.searchParams);
    forwardParams.delete("__path");
    forwardParams.delete("path");
    const qs = forwardParams.toString();
    const upstreamUrl = `https://generativelanguage.googleapis.com/${targetPath}${qs ? `?${qs}` : ""}`;

    const headers = {};
    if (req.headers["content-type"]) {
      headers["content-type"] = req.headers["content-type"];
    } else {
      headers["content-type"] = "application/json";
    }
    if (req.headers["x-goog-api-key"]) {
      headers["x-goog-api-key"] = req.headers["x-goog-api-key"];
    }

    let body;
    if (req.body !== undefined && req.body !== null) {
      body = typeof req.body === "string" || Buffer.isBuffer(req.body)
        ? req.body
        : JSON.stringify(req.body);
    }

    const upstream = await fetch(upstreamUrl, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(25000),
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
    console.error("Gemini proxy error:", err);
    return res.status(502).json({ error: "Gemini proxy upstream error" });
  }
};
