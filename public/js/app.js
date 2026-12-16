const POLL_INTERVAL_MS = 60_000;
// Holds "Checking…" long enough to read and lets the cards finish entering before statuses land.
const MIN_CHECKING_MS = 900;
const STATUS_LABELS = { checking: "Checking", online: "Online", offline: "Offline", error: "Unreachable" };

const main = document.getElementById("main");
const searchInput = document.getElementById("search");
const noResults = document.getElementById("no-results");
const toolbar = document.getElementById("toolbar");
const stats = document.getElementById("stats");
const statsText = stats.firstElementChild;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let currentConfig = main.dataset.config;
let searchTerm = "";

// --- Rendering -------------------------------------------------------------

function render(config) {
	document.title = config.pageTitle;
	document.getElementById("title").textContent = config.title;
	document.getElementById("subtitle").textContent = config.subtitle;
	document.getElementById("favicon").href = config.icon;
	toolbar.dataset.count = String(config.services.length);

	renderGroups(config.services);
	applyFilter();
	statsText.textContent = "Checking…";
	stats.dataset.state = "checking";
	checkAllStatuses(MIN_CHECKING_MS);
}

function renderGroups(services) {
	main.replaceChildren();

	if (services.length === 0) {
		main.append(document.getElementById("setup-template").content.cloneNode(true));
		return;
	}

	// Services with a group get a labeled section; ungrouped ones share a grid.
	const groups = new Map();
	for (const service of services) {
		const key = service.group || "";
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key).push(service);
	}

	let index = 0;
	for (const [name, groupServices] of groups) {
		const section = document.createElement("section");
		section.className = "group";
		if (name) {
			const heading = document.createElement("h2");
			heading.className = "group-title";
			heading.textContent = name;
			section.append(heading);
		}
		const grid = document.createElement("ul");
		grid.className = "grid";
		grid.setAttribute("role", "list");
		grid.append(...groupServices.map((service) => renderCard(service, index++)));
		section.append(grid);
		main.append(section);
	}
}

function renderIcon(service) {
	const well = document.createElement("span");
	well.className = "card-icon";
	well.setAttribute("aria-hidden", "true");
	const showInitial = () => {
		well.replaceChildren(service.title.charAt(0).toUpperCase());
	};
	if (service.icon) {
		const img = document.createElement("img");
		img.src = service.icon;
		img.alt = "";
		img.width = 28;
		img.height = 28;
		img.decoding = "async";
		img.addEventListener("error", showInitial, { once: true });
		well.append(img);
	} else {
		showInitial();
	}
	return well;
}

function renderCard(service, index) {
	const item = document.createElement("li");
	item.style.setProperty("--i", String(Math.min(index, 12)));
	item.dataset.search = `${service.title} ${service.url} ${service.group || ""}`.toLowerCase();

	const card = document.createElement("a");
	card.className = "card";
	card.href = service.url;
	card.target = "_blank";
	card.rel = "noopener noreferrer";
	card.dataset.url = service.url;
	card.dataset.status = "checking";
	card.title = `${service.title} (${service.url})`;

	const status = document.createElement("span");
	status.className = "card-status";
	status.innerHTML = `<span class="status-dot" aria-hidden="true"></span><span class="status-label">${STATUS_LABELS.checking}</span>`;

	const name = document.createElement("span");
	name.className = "card-name";
	name.textContent = service.title;

	const host = document.createElement("span");
	host.className = "card-host";
	host.textContent = new URL(service.url).host;

	card.append(renderIcon(service), status, name, host);
	item.append(card);
	return item;
}

// --- Setup page --------------------------------------------------------------

// The Clipboard API needs a secure context, so plain-http LAN addresses fall back to execCommand.
async function copyText(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const area = document.createElement("textarea");
		area.value = text;
		area.style.cssText = "position:fixed;opacity:0";
		document.body.append(area);
		area.select();
		const copied = document.execCommand("copy");
		area.remove();
		return copied;
	}
}

let copyResetTimer;
main.addEventListener("click", async (event) => {
	const button = event.target.closest("[data-copy]");
	if (!button) return;
	const copied = await copyText(document.getElementById(button.dataset.copy).textContent);
	button.textContent = copied ? "Copied" : "Copy Failed";
	document.getElementById("copy-status").textContent = copied ? "Example config copied" : "Copy failed";
	clearTimeout(copyResetTimer);
	copyResetTimer = setTimeout(() => {
		button.textContent = "Copy";
	}, 2000);
});

// --- Search ------------------------------------------------------------------

const visibleCards = () => main.querySelectorAll("li:not([hidden]) .card");

function setSearch(value) {
	searchTerm = value.trim().toLowerCase();
	applyFilter();
}

searchInput.addEventListener("input", () => setSearch(searchInput.value));

searchInput.addEventListener("keydown", (event) => {
	if (event.key === "Enter" && searchTerm) {
		event.preventDefault();
		visibleCards()[0]?.click();
	} else if (event.key === "Escape") {
		searchInput.value = "";
		setSearch("");
		searchInput.blur();
	}
});

document.addEventListener("keydown", (event) => {
	const typing = event.target.closest("input, textarea, select, [contenteditable]");
	if (event.key !== "/" || typing || toolbar.dataset.count === "0") return;
	event.preventDefault();
	searchInput.focus();
});

function applyFilter() {
	const items = main.querySelectorAll("li");
	for (const item of items) {
		item.hidden = Boolean(searchTerm) && !item.dataset.search.includes(searchTerm);
	}

	// Hide groups with no matching services.
	for (const group of main.querySelectorAll(".group")) {
		group.hidden = !group.querySelector("li:not([hidden])");
	}

	// The first match is what Enter opens, so mark it.
	const matches = visibleCards();
	main.querySelector(".card.is-match")?.classList.remove("is-match");
	if (searchTerm) matches[0]?.classList.add("is-match");

	noResults.hidden = matches.length > 0 || items.length === 0;
}

// --- Status checks -----------------------------------------------------------

function setStatus(card, status) {
	card.dataset.status = status;
	card.querySelector(".status-label").textContent = STATUS_LABELS[status];
}

async function fetchStatus(card) {
	try {
		const response = await fetch(`/api/health?url=${encodeURIComponent(card.dataset.url)}`);
		const { status } = await response.json();
		return response.ok && (status === "online" || status === "offline") ? status : "error";
	} catch {
		return "error";
	}
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Applies every status in one frame so the dots change together instead of flickering in one by one.
async function checkAllStatuses(minDuration = 0) {
	const cards = [...main.querySelectorAll(".card")];
	if (cards.length === 0) return;
	const [statuses] = await Promise.all([Promise.all(cards.map(fetchStatus)), wait(minDuration)]);
	// A config change re-rendered the cards while these checks ran.
	if (!cards[0].isConnected) return;
	cards.forEach((card, i) => {
		setStatus(card, statuses[i]);
	});
	updateStats(cards);
}

function updateStats(cards) {
	const online = cards.filter((card) => card.dataset.status === "online").length;
	const text = `${online}/${cards.length} Online`;
	stats.dataset.state = online === cards.length ? "ok" : "down";
	if (statsText.textContent === text) return;
	statsText.textContent = text;
	if (!reducedMotion.matches) {
		statsText.animate([{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1 }], {
			duration: 400,
			easing: "cubic-bezier(0.16, 1, 0.3, 1)"
		});
	}
}

// --- Polling -----------------------------------------------------------------

// Re-renders only when the config changed; otherwise just refreshes statuses.
async function refresh() {
	try {
		const response = await fetch("/config.json", { cache: "no-store" });
		const text = await response.text();
		if (response.ok && text !== currentConfig) {
			currentConfig = text;
			render(JSON.parse(text));
			return;
		}
	} catch {
		// Server unreachable; keep showing the last good render.
	}
	checkAllStatuses();
}

render(JSON.parse(currentConfig));
setInterval(() => {
	if (!document.hidden) refresh();
}, POLL_INTERVAL_MS);
document.addEventListener("visibilitychange", () => {
	if (!document.hidden) refresh();
});
