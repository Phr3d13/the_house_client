import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 9008;
const HTML_PATH = path.join(__dirname, 'index.html');

const mimeTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  // Always serve the main HTML file
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.readFile(HTML_PATH, 'utf8', (err, data) => {
      if (err) {
        res.writeHead(500);
        res.end('Error loading client');
        return;
      }
      res.end(data);
    });
    return;
  }

  // Serve static assets
  const ext = path.extname(req.url);
  const contentType = mimeTypes[ext] || 'text/plain';
  const assetPath = path.join(__dirname, req.url);

  fs.access(assetPath, fs.constants.R_OK, (err) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    fs.readFile(assetPath, (err, data) => {
      if (err) {
        res.writeHead(500);
        res.end('Error reading file');
        return;
      }

      res.writeHead(200, { 'Content-Type': contentType });
      res.end(data);
    });
  });
});

server.listen(PORT, () => {
  console.log(`The House Client UI running on http://localhost:${PORT}`);
});
