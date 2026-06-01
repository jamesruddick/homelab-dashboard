import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = new Hono();

const PORT = parseInt(process.env.PORT || "8080", 10);

app.use("/*", serveStatic({ root: join(__dirname, "public") }));

const server = serve({
    fetch: app.fetch,
    port: PORT,
    hostname: "0.0.0.0"
}, () => {
    console.log(`Homelab Dashboard live at http://localhost:${PORT}`);
});

const shutdown = () => {
    console.log("Homelab Dashboard received shutdown signal. Closing active connections...");
    server.close(() => {
        console.log("Homelab Dashboard terminated successfully.");
        process.exit(0);
    });
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
