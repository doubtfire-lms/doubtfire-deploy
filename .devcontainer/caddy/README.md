# Local HTTPS on macOS

1. Reopen the project in the VS Code devcontainer. If Rails and Angular don't start automatically, run the **Serve** task.
2. In macOS Terminal, trust Caddy's root certificate once.

   ```sh
   docker cp ontrack-caddy:/data/caddy/pki/authorities/local/root.crt /tmp/ontrack-caddy-root.crt
   sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain /tmp/ontrack-caddy-root.crt
   ```

3. Check the API from macOS Terminal.

   ```sh
   curl --fail --noproxy '*' https://ontrack.localhost/api/health
   ```

4. Restart your browser and open [OnTrack](https://ontrack.localhost) or [Moodle](https://moodle.localhost).
