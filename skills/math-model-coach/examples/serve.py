#!/usr/bin/env python3
"""本地预览服务器:带 Cache-Control: no-store,杜绝浏览器缓存旧版页面(文件常改的教研场景)。"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os

os.chdir(os.path.dirname(os.path.abspath(__file__)))

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("0.0.0.0", 8765), Handler)
    print("serving on :8765 (no-store)")
    srv.serve_forever()
