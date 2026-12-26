"""Serve the preview with both production rigs and sedan."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parents[3]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(root / "art"), **kwargs)

    def translate_path(self, path):
        if path in ("/sedan.glb", "/civilian.glb", "/resident.glb"):
            return str(root / "web/public/models/buceo" / (
                "sedan-street.glb" if path == "/sedan.glb" else "rocketbox" + path
            ))
        return super().translate_path(path)


ThreadingHTTPServer(("127.0.0.1", 8793), Handler).serve_forever()
