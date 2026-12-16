# Homelab Dashboard

A fast, self-hosted start page for your homelab. List your services in one JSON file, and the dashboard shows each one with its live status.

## Features

- **One config file** for services, groups, icons and the page title. Changes apply without a restart.
- **Live status** for every service, refreshed each minute, with an online count in the header.
- **Instant search**: press `/` to search, `Enter` to open the top match and `Esc` to clear.
- **Works anywhere** from a 320px phone up to a desktop, and installs to your home screen.
- **Accessible**: keyboard friendly, screen reader labels and reduced motion support.

## Quick Start

```bash
git clone https://github.com/jamesruddick/homelab-dashboard.git
cd homelab-dashboard
docker compose up -d --build
```

Open http://localhost:8080. Until you add a config, the page shows an example you can copy.

## Configuration

Everything you provide lives in `data/`, which `compose.yaml` mounts into the container:

```
data/
├── services_config.json
└── icons/
    └── arcane.png
```

Create `data/services_config.json`:

```json
{
  "title": "homelab.net",
  "subtitle": "Everything running on my homelab, at a glance.",
  "services": [
    {
      "title": "Arcane",
      "url": "http://arcane.homelab.net",
      "icon": "/icons/arcane.png",
      "group": "Infrastructure"
    }
  ]
}
```

| Field              | Required | Description                                                                   |
| ------------------ | -------- | ----------------------------------------------------------------------------- |
| `title`            | No       | Page heading. The browser tab shows `<title> - Homelab Dashboard`.            |
| `subtitle`         | No       | Line shown under the heading.                                                 |
| `icon`             | No       | Favicon, such as `/icons/homelab.png`. Defaults to the bundled icon.          |
| `services[].title` | Yes      | Service name.                                                                 |
| `services[].url`   | Yes      | `http` or `https` address. Also used for the status check.                    |
| `services[].icon`  | No       | Icon path, such as `/icons/arcane.png`. Without one, the card shows a letter. |
| `services[].group` | No       | Section heading. Services with the same group appear together.                |

Put icon files in `data/icons/` and reference them as `/icons/<file>`. Services missing a title or a valid URL are skipped and logged.

## Development

Requires Node.js 24 or later.

```bash
npm install
npm run dev        # Start and restart on changes to app.mjs or public/
npm run dev:check  # Format and lint with Biome
npm run dev:update # Check for dependency updates
```

## API

| Endpoint                    | Description                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `GET /config.json`          | The current config.                                                                    |
| `GET /api/health?url=<url>` | Status of a configured service: `{ "status": "online" }` or `{ "status": "offline" }`. |

The health check only accepts URLs from your config, so it can't be used to reach other addresses.

## License

MIT
