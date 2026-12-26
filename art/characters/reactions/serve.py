"""Serve art and the single traffic model used in the preview."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ART = Path(__file__).resolve().parents[2]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ART), **kwargs)

    def translate_path(self, path):
        if path == "/sedan.glb":
            return str(ART.parent / "web/public/models/buceo/sedan-street.glb")
        return super().translate_path(path)


ThreadingHTTPServer(("127.0.0.1", 8791), Handler).serve_forever()
