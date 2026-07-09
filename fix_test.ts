// Just testing if we can serve static files
import { cfg } from "./src/config";
import { handlerLogin, handlerRefresh, handlerRevoke } from "./src/api/auth";
import { errorHandlingMiddleware, cacheMiddleware, withConfig } from "./src/api/middleware";
import { handlerUsersCreate } from "./src/api/users";
import { handlerVideoGet, handlerVideoMetaCreate, handlerVideoMetaDelete, handlerVideosRetrieve } from "./src/api/video-meta";
import { handlerUploadVideo } from "./src/api/videos";
import { handlerUploadThumbnail, handlerGetThumbnail } from "./src/api/thumbnails";
import { handlerReset } from "./src/api/reset";
import { ensureAssetsDir } from "./src/api/assets";

ensureAssetsDir(cfg);

Bun.serve({
  port: Number(cfg.port),
  development: cfg.platform === "dev",
  routes: {
    "/api/login": { POST: withConfig(cfg, handlerLogin) },
    //...
  },

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/") {
        const f = Bun.file("./src/app/index.html");
        return new Response(await f.bytes(), { headers: { "Content-Type": "text/html" } });
    }
    if (path.startsWith("/assets")) {
      return cacheMiddleware(() => serveStaticFile(path.replace("/assets/", ""), cfg.assetsRoot))(req);
    }
    if (path === "/app.js") {
        const f = Bun.file("./src/app/app.js");
        return new Response(await f.bytes(), { headers: { "Content-Type": "application/javascript" } });
    }
    if (path === "/styles.css") {
        const f = Bun.file("./src/app/styles.css");
        return new Response(await f.bytes(), { headers: { "Content-Type": "text/css" } });
    }

    return new Response("Not Found", { status: 404 });
  },
  error(err) { return errorHandlingMiddleware(cfg, err); },
});

async function serveStaticFile(relativePath: string, basePath: string) {
  const filePath = `${basePath}/${relativePath}`;
  try {
    const f = Bun.file(filePath);
    return new Response(await f.bytes(), { headers: { "Content-Type": f.type || "application/octet-stream" } });
  } catch {
    return new Response("File not found", { status: 404 });
  }
}
