"""v676 本地预览：静态托管 dist，/api 反代到 https://hergent.cn（验生产构建产物）"""
import http.server, socketserver, urllib.request, urllib.error, os, sys, gzip, io

ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/dist'
UP = 'https://hergent.cn'
PORT = 5198

MIME = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
        '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json',
        '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp'}


class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def _proxy(self):
        url = UP + self.path
        n = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(n) if n else None
        req = urllib.request.Request(url, data=body, method=self.command)
        for k, v in self.headers.items():
            if k.lower() in ('host', 'connection', 'accept-encoding', 'content-length'):
                continue
            req.add_header(k, v)
        req.add_header('Accept-Encoding', 'identity')
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
                self.send_response(r.status)
                for k, v in r.getheaders():
                    if k.lower() in ('transfer-encoding', 'connection', 'content-encoding', 'content-length'):
                        continue
                    self.send_header(k, v)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        except urllib.error.HTTPError as e:
            data = e.read()
            self.send_response(e.code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            msg = str(e).encode()
            self.send_response(502)
            self.send_header('Content-Length', str(len(msg)))
            self.end_headers()
            self.wfile.write(msg)

    def _static(self):
        p = self.path.split('?')[0]
        if p == '/':
            p = '/index.html'
        fp = os.path.join(ROOT, p.lstrip('/'))
        if not os.path.isfile(fp):
            fp = os.path.join(ROOT, 'index.html')
        ext = os.path.splitext(fp)[1].lower()
        with open(fp, 'rb') as f:
            data = f.read()
        self.send_response(200)
        self.send_header('Content-Type', MIME.get(ext, 'application/octet-stream'))
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do(self):
        if self.path.startswith('/api'):
            self._proxy()
        else:
            self._static()

    do_GET = do
    do_POST = do
    do_PUT = do
    do_DELETE = do
    do_PATCH = do


class S(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == '__main__':
    with S(('127.0.0.1', PORT), H) as httpd:
        print('serving on', PORT, 'root=', ROOT, flush=True)
        httpd.serve_forever()
