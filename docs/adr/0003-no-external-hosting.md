# No external hosting services

The daemon, the web app and all session data stay on the owner's machine; no cloud hosting, tunnels-as-a-service or third-party servers may receive session content. Remote access is Tailscale serve (ADR 0004). Web Push is allowed: it passes the browser vendor's push service (APNs, FCM), but the payload is end-to-end encrypted with keys only the daemon and the device hold.

An SSH Side runs on a machine the owner chose to connect to; it counts as the owner's machine, not an external host.

Exception: a Channel the user turned on sends content of its linked sessions to its chat platform (ADR 0023).
