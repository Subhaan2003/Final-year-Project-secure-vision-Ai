"""Secure Vision AI: the service on the on-premises machine.

It reads the cameras on the home network and reports to the backend. Modules:

    __main__   commands: setup, run, stop, status
    service    the three regular calls to the backend, and which cameras run
    api        the backend's machine API
    camera     one camera: connect, watch, reconnect
    rtsp       asks a camera one question: does it answer, with this password, in H.264?
    video      reads the video
    detection  where the AI plugs in (nothing yet)
    live       live video for the web app: which cameras are open, and for whom
    gate       the only part that the internet can reach; checks every request
    access     checks the live-view tokens
    mediamtx   the streaming gateway (another program)
    tailscale  the public https address (another program)
    children   other programs end together with this service
    settings   address and machine token; files of this service
    instance   only one copy at a time; clean stop
    logs       log file without secrets
"""

# Shown to Administrators on System health.
VERSION = "onprem-0.2.0"
