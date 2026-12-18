<p align="center">
	<img alt="OnTrack logo" src="./ontrack-logo.png" width="192">
</p>

# OnTrack Deployment

OnTrack (formerly Doubtfire) is a feedback-driven learning support system. This repository brings
together the OnTrack services and is the central place for development and
deployment instructions.

Learn how to set up units, create tasks and manage feedback with the
[OnTrack Quick Start Guide](https://learninginnovators.org/docs) from Learning Innovators.

## Deployment and releases

For new production deployments, use the templates for the **latest stable**
release. For existing installations, follow the [upgrade order](#upgrade-order)
below. The `development` branch contains unreleased changes.

| Version | Status               | Deployment                                        | Upgrade guide               |
| ------- | -------------------- | ------------------------------------------------- | --------------------------- |
| 12.0.0  | 🟠 Prerelease        | Testing only                                      | Mid-2027 (tentative)        |
| 11.2.x  | 🟠 Prerelease        | Testing only                                      | 1st Feb 2027 (tentative)    |
| 11.1.x  | 🟢 **Latest stable** | [Templates][templates-11-1] · [Setup][setup-11-1] | [From 11.0.x][upgrade-11-1] |
| 11.0.x  | 🔵 Maintenance       | [Templates][templates-11-0] · [Setup][setup-11-0] | [From 10.x][upgrade-11-0]   |
| 10.0.x  | 🔴 End of life (EOL) | No new deployments                                | [To 11.0.x][upgrade-11-0]   |

### Upgrade order

**Follow each major and minor upgrade guide in order.** At each step, use
the matching release templates and complete the guide's migrations and checks
before starting the next upgrade.

- **From 10.x**, [upgrade to 11.0.x][upgrade-11-0] first, then
  [upgrade to 11.1.x][upgrade-11-1].
- **From 11.0.x**, [upgrade to 11.1.x][upgrade-11-1] before considering 11.2.x.

For production, stay on 11.1.x until 11.2.x is stable and the
11.1.x to 11.2.x upgrade guide is available.

[templates-11-1]: https://github.com/doubtfire-lms/doubtfire-deploy/tree/11.1.x/production
[setup-11-1]: https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/DEPLOYING.md
[upgrade-11-1]: https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/UPGRADING-11.0-TO-11.1.md
[templates-11-0]: https://github.com/doubtfire-lms/doubtfire-deploy/tree/11.0.x/production
[setup-11-0]: https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.0.x/DEPLOYING.md
[upgrade-11-0]: https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.0.x/UPGRADING-10-TO-11.md

## Development

You need [Git](https://git-scm.com/), [Docker](https://www.docker.com/), and
[Visual Studio Code](https://code.visualstudio.com/) with the
[Dev Containers extension](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers).
The container installs the other recommended editor extensions automatically.

```sh
git clone --recurse-submodules https://github.com/doubtfire-lms/doubtfire-deploy.git
cd doubtfire-deploy
code .
```

In VS Code, open the Command Palette (`Cmd+Shift+P` on macOS or
`Ctrl+Shift+P` on Windows/Linux), then run **Dev Containers: Reopen in
Container**. The container sets up the dependencies and development services,
then starts the API and web app.
Open <http://localhost:4200> when startup is complete.

## Deployment Quick Start

This example installs 11.1.x on a new server. For an existing installation,
follow the [upgrade order](#upgrade-order).

The deployment commands use Docker Compose v2 (`docker compose`) and require
`docker-compose-v2`. The legacy Docker Compose v1 command (`docker-compose`) is
not supported.

```sh
sudo apt install docker-compose-v2
```

The [production template][templates-11-1] runs the published OnTrack Docker
images together with MariaDB, Redis, PDF generation, and a Caddy reverse
proxy. See the [deployment guide][setup-11-1] for the full setup.

```sh
git clone --branch 11.1.x https://github.com/doubtfire-lms/doubtfire-deploy.git
cd doubtfire-deploy/production
```

### Configure the deployment

1. Configure your domain and DNS, then obtain a TLS certificate.
2. Map the certificate and private key into the `proxy` service in
   [`docker-compose.yml`](https://github.com/doubtfire-lms/doubtfire-deploy/blob/11.1.x/production/docker-compose.yml).
3. Configure the public address, upstream services, TLS paths, and Caddy file
   serving in `web/caddy.env.local`.
4. Set the institution domain and other institution settings in
   `api/.env.production.local`. Ensure `CADDY_DOWNLOAD_AUTH_SECRET` has the same
   value in both API and Caddy environment files.

The example passwords and secrets in `api/.env.production` may be replaced
after confirming that the stack starts, but replace them before exposing the
deployment publicly or storing real data.

### Start OnTrack

Validate the configuration, download the images, and start the services:

```sh
docker compose config
docker compose pull
docker compose up -d
```

Use `docker compose logs -f` to follow startup. The application can take up to
30 seconds to start.

### Initialise a new database

Run this once for a new deployment with an empty database:

```sh
docker compose exec -e DISABLE_DATABASE_ENVIRONMENT_CHECK=1 pdfgen rails db:setup db:init
```

> [!WARNING]
> This command rebuilds the database and will erase existing data.
> When prompted to run it in production, enter `Yes` exactly as shown.

> [!NOTE]
> If the `database` authentication method is enabled, you will also be asked to enter and
> confirm the initial admin password.

After initialisation, open a Rails console in the API container:

```sh
docker compose exec pdfgen rails console
```

Then inspect the first user to confirm that the `aadmin` account was created:

```ruby
User.first
```

### Apply database migrations

Run migrations after initialising the database and after every OnTrack update:

```sh
docker compose exec pdfgen rails db:migrate
```

That's it! You can now log in and explore OnTrack. Visit the
[OnTrack Deployment Wiki](https://github.com/doubtfire-lms/doubtfire-deploy/wiki) for more
guidance, or [create an issue](https://github.com/doubtfire-lms/doubtfire-deploy/issues/new)
if you run into deployment problems.

## Contributing

Planning to contribute? Start with [CONTRIBUTING.md](CONTRIBUTING.md) for useful
development tips, repository and branching guidance, testing workflows, and the
steps for submitting a pull request.

## License

Licensed under the GNU Affero General Public License (AGPL) v3.
