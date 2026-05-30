import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

const PORT = process.env.PORT || 8080;

app.use(express.static(join(__dirname, "public")));

const server = app.listen(PORT, "0.0.0.0", () => 
    console.log(`Homelab Dashboard live at http://localhost:${PORT}`)
);

const shutdown = () => {
	console.log("Homelab Dashboard received shutdown signal. Closing active connections...");
	server.close(() => {
		console.log("Homelab Dashboard terminated successfully.");
		process.exit(0);
	});
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
