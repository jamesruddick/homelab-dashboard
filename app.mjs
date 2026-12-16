import { access, readFile, watch } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { etag } from "hono/etag";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(ROOT_DIR, "public");
const DATA_DIR = process.env.DATA_DIR || join(ROOT_DIR, "data");
const CONFIG_FILE = "services_config.json";
const CONFIG_PATH = join(DATA_DIR, CONFIG_FILE);
const PORT = Number(process.env.PORT) || 8080;

const DEFAULT_TITLE = "Homelab Dashboard";
const DEFAULT_ICON = "/icons/default.png";
const HEALTH_TIMEOUT_MS = 5000;
const HEALTH_CACHE_MS = 30_000;
const WATCH_RETRY_MS = 5000;

// --- Config ---------------------------------------------------------------

const optionalString = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

function isHttpUrl(value) {
	try {
		return ["http:", "https:"].includes(new URL(value).protocol);
	} catch {
		return false;
	}
}

function normalizeConfig(raw = {}) {
	if (raw.services !== undefined && !Array.isArray(raw.services)) {
		throw new Error("services must be an array");
	}

	const services = [];
	for (const service of raw.services ?? []) {
		const title = optionalString(service?.title);
		if (!title || !isHttpUrl(service.url)) {
			console.warn(`Skipping service without a title or http(s) url: ${JSON.stringify(service)}`);
			continue;
		}
		services.push({
			title,
			url: service.url,
			icon: optionalString(service.icon),
			group: optionalString(service.group)
		});
	}

	const title = optionalString(raw.title) ?? DEFAULT_TITLE;
	return {
		title,
		pageTitle: title === DEFAULT_TITLE ? DEFAULT_TITLE : `${title} - ${DEFAULT_TITLE}`,
		subtitle: optionalString(raw.subtitle) ?? "",
		icon: optionalString(raw.icon) ?? DEFAULT_ICON,
		services
	};
}

let config;
let serviceUrls;
const healthCache = new Map();

function setConfig(next) {
	config = next;
	serviceUrls = new Set(next.services.map((service) => service.url));
	healthCache.clear();
}

async function loadConfig() {
	try {
		setConfig(normalizeConfig(JSON.parse(await readFile(CONFIG_PATH, "utf8"))));
		console.log(`Loaded ${config.services.length} services from ${CONFIG_PATH}`);
	} catch (err) {
		if (err.code === "ENOENT") {
			setConfig(normalizeConfig());
			console.log(`No ${CONFIG_PATH} found. Showing the setup page.`);
		} else if (config) {
			console.error(`Failed to load ${CONFIG_PATH}: ${err.message}. Keeping the previous config.`);
		} else {
			setConfig(normalizeConfig());
			console.error(`Failed to load ${CONFIG_PATH}: ${err.message}. Showing the setup page.`);
		}
	}
}

await loadConfig();

// Reload on change so services can be edited without a restart. If the data folder is missing
// or gets removed, keep checking for it so a newly created config still loads.
async function watchConfig() {
	try {
		for await (const event of watch(DATA_DIR, { persistent: false })) {
			if (event.filename === CONFIG_FILE) await loadConfig();
		}
	} catch (err) {
		if (err.code !== "ENOENT") return console.warn(`Not watching ${DATA_DIR} for changes: ${err.message}`);
	}
	setTimeout(async () => {
		const found = await access(DATA_DIR).then(
			() => true,
			() => false
		);
		if (found) await loadConfig();
		watchConfig();
	}, WATCH_RETRY_MS).unref();
}

watchConfig();

// --- Health checks --------------------------------------------------------

// Any HTTP response counts as online: the service is reachable even if it answers 401 or 500.
async function probe(url) {
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
		await response.body?.cancel();
		return { status: "online" };
	} catch {
		return { status: "offline" };
	}
}

// Caches the in-flight promise too, so several open tabs share one probe per service.
function checkHealth(url) {
	const cached = healthCache.get(url);
	if (cached && cached.expires > Date.now()) return cached.result;
	const result = probe(url);
	healthCache.set(url, { result, expires: Date.now() + HEALTH_CACHE_MS });
	return result;
}

// --- Build info -----------------------------------------------------------

const pkg = JSON.parse(await readFile(join(ROOT_DIR, "package.json"), "utf8"));

const build = {
	version: pkg.version,
	repoUrl: (pkg.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, "")
};

// --- Page -----------------------------------------------------------------

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);

const template = await readFile(join(PUBLIC_DIR, "index.html"), "utf8");

// Rendered on the server so the title, favicon and cards appear without a flash.
// One pass, so placeholders inside config values are never substituted.
function renderPage() {
	const values = {
		...build,
		...config,
		serviceCount: String(config.services.length),
		config: JSON.stringify(config)
	};
	return template.replace(/\{\{(\w+)\}\}/g, (match, key) =>
		typeof values[key] === "string" ? escapeHtml(values[key]) : match
	);
}

// --- App ------------------------------------------------------------------

const app = new Hono();

app.use(logger(), compress(), etag(), secureHeaders());

// Asset URLs aren't fingerprinted, so browsers must revalidate (cheap with ETags) to pick up edits.
app.use(async (c, next) => {
	await next();
	if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-cache");
});

app.get("/", (c) => c.html(renderPage()));
app.get("/index.html", (c) => c.redirect("/"));
app.get("/config.json", (c) => c.json(config));

app.get("/manifest.webmanifest", (c) =>
	c.body(
		JSON.stringify({
			name: config.pageTitle,
			short_name: config.title,
			description: "Self-hosted homelab services dashboard",
			start_url: "/",
			display: "standalone",
			background_color: "#0b0c0e",
			theme_color: "#0b0c0e",
			icons: [{ src: config.icon, sizes: "any" }]
		}),
		200,
		{ "Content-Type": "application/manifest+json" }
	)
);

// Server-side check avoids CORS. Only configured URLs are allowed, so this can't be used as an open proxy.
app.get("/api/health", async (c) => {
	const url = c.req.query("url");
	if (!url || !serviceUrls.has(url)) return c.json({ error: "Unknown service URL" }, 404);
	return c.json(await checkHealth(url));
});

// User-supplied icons first; anything not found falls through to the bundled files.
app.use("/icons/*", serveStatic({ root: DATA_DIR }));
app.use("/*", serveStatic({ root: PUBLIC_DIR }));

const server = serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" }, () => {
	console.log(`Homelab Dashboard live at http://localhost:${PORT}`);
});

function shutdown() {
	console.log("Homelab Dashboard received shutdown signal. Closing active connections...");
	server.close(() => {
		console.log("Homelab Dashboard terminated successfully.");
		process.exit(0);
	});
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
