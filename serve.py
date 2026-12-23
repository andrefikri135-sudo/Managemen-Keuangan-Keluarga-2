#!/usr/bin/env python3
"""Server lokal untuk mencoba: python3 serve.py lalu buka http://localhost:8080"""
import functools, http.server, os
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=os.path.dirname(os.path.abspath(__file__)))
H.func.extensions_map.update({'.js': 'text/javascript', '.json': 'application/json'})
http.server.ThreadingHTTPServer(('127.0.0.1', 8080), H).serve_forever()
