const fs = require("fs");
const http = require("http");
const path = require("path");
const { AuthStore } = require("./auth");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function json(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];

    req.on("data", (chunk) => {
      chunks.push(chunk);
    });

    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });

    req.on("error", reject);
  });
}

function getAuthToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    return null;
  }

  return header.slice("Bearer ".length).trim();
}

function serveStaticFile(rootDir, res, fileName) {
  const target = path.join(rootDir, fileName);
  if (!fs.existsSync(target)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const ext = path.extname(target);
  const mimeType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mimeType });
  fs.createReadStream(target).pipe(res);
}

async function startDashboardServer({ storage, sessionManager }) {
  const data = storage.getData();
  const authStore = new AuthStore(path.dirname(storage.filePath), data.settings.userName);
  const staticRoot = path.join(__dirname, "dashboard");
  const port = data.settings.dashboardPort;
  const host = data.settings.dashboardHost;

  const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url, `http://${req.headers.host || `${host}:${port}`}`);

    if (req.method === "POST" && requestUrl.pathname === "/api/login") {
      try {
        const body = await readBody(req);
        const user = authStore.verifyCredentials(body.username, body.password);

        if (!user) {
          json(res, 401, { error: "Invalid username or password." });
          return;
        }

        json(res, 200, {
          token: authStore.createToken(user),
          user
        });
      } catch (error) {
        json(res, 400, { error: "Unable to read login payload." });
      }
      return;
    }

    if (requestUrl.pathname.startsWith("/api/")) {
      const token = getAuthToken(req);
      const user = authStore.verifyToken(token);

      if (!user) {
        json(res, 401, { error: "Unauthorized" });
        return;
      }

      if (req.method === "GET" && requestUrl.pathname === "/api/overview") {
        json(res, 200, {
          user,
          activeSession: sessionManager.getPublicState(),
          today: sessionManager.getDaySummary(),
          recentDays: sessionManager.getRecentSummaries(10)
        });
        return;
      }

      if (req.method === "GET" && requestUrl.pathname.startsWith("/api/day/")) {
        const dateKey = requestUrl.pathname.replace("/api/day/", "");
        json(res, 200, sessionManager.getDaySummary(dateKey));
        return;
      }

      json(res, 404, { error: "Not found" });
      return;
    }

    if (requestUrl.pathname === "/") {
      serveStaticFile(staticRoot, res, "index.html");
      return;
    }

    if (requestUrl.pathname === "/styles.css") {
      serveStaticFile(staticRoot, res, "styles.css");
      return;
    }

    if (requestUrl.pathname === "/app.js") {
      serveStaticFile(staticRoot, res, "app.js");
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });

  return {
    port,
    host,
    publicUrl: `http://${host}:${port}`,
    stop: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  };
}

module.exports = {
  startDashboardServer
};
