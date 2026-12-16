# Local HTTPS on macOS and Windows

1. Reopen the project in the VS Code devcontainer. If Rails and Angular don't start automatically, run the **Serve** task.
2. Trust Caddy's root certificate once. Run the commands for your operating system on the host, outside the devcontainer.

   **macOS** — Open Terminal.

   ```sh
   docker cp ontrack-caddy:/data/caddy/pki/authorities/local/root.crt /tmp/ontrack-caddy-root.crt
   sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain /tmp/ontrack-caddy-root.crt
   ```

   **Windows** — Open PowerShell as Administrator to trust the certificate for all users. To trust it for your account only, open PowerShell normally and replace `Cert:\LocalMachine\Root` with `Cert:\CurrentUser\Root`.

   ```powershell
   docker cp ontrack-caddy:/data/caddy/pki/authorities/local/root.crt "$env:TEMP\ontrack-caddy-root.crt"
   Import-Certificate -FilePath "$env:TEMP\ontrack-caddy-root.crt" -CertStoreLocation Cert:\LocalMachine\Root
   ```

3. Check the API from the same terminal.

   **macOS**

   ```sh
   curl --fail --noproxy '*' https://ontrack.localhost/api/health
   ```

   **Windows**

   ```powershell
   curl.exe --fail --noproxy "*" https://ontrack.localhost/api/health
   ```

4. Restart your browser and open [OnTrack](https://ontrack.localhost) or [Moodle](https://moodle.localhost).
