import webbrowser
from server import ThreadingHTTPServer, Handler
with ThreadingHTTPServer(('127.0.0.1',8787),Handler) as server:
    print('Local preview: http://127.0.0.1:8787')
    webbrowser.open('http://127.0.0.1:8787')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
