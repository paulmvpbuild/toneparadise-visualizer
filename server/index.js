import Fastify from 'fastify';
import cors from '@fastify/cors';
import { execFile } from 'child_process';
import { promisify } from 'util';
import https from 'https';
import http from 'http';

const exec = promisify(execFile);
const app = Fastify({ logger: true });

await app.register(cors, { origin: true });

// Health check
app.get('/', async () => ({ status: 'ok', service: 'visualizer-proxy' }));

// Stream audio for a YouTube video (proxied to avoid CORS)
app.get('/stream', async (request, reply) => {
  const { v } = request.query;

  if (!v || typeof v !== 'string') {
    return reply.code(400).send({ error: 'Missing video ID parameter "v"' });
  }

  if (!/^[a-zA-Z0-9_-]{11}$/.test(v)) {
    return reply.code(400).send({ error: 'Invalid video ID format' });
  }

  try {
    const url = `https://www.youtube.com/watch?v=${v}`;
    const ytdlp = process.env.YTDLP_PATH || '/opt/homebrew/bin/yt-dlp';
    const { stdout } = await exec(ytdlp, [
      '--no-warnings',
      '--no-playlist',
      '-f', 'bestaudio[ext=m4a]/bestaudio',
      '-g',
      url,
    ], { timeout: 30000 });

    const audioUrl = stdout.trim();
    if (!audioUrl) {
      return reply.code(404).send({ error: 'No audio stream found' });
    }

    // Pipe the audio through our server to avoid CORS
    const fetcher = audioUrl.startsWith('https') ? https : http;

    return new Promise((resolve, reject) => {
      const proxyReq = fetcher.get(audioUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          ...(request.headers.range ? { Range: request.headers.range } : {}),
        },
      }, (proxyRes) => {
        // Forward content headers
        const headers = {
          'Content-Type': proxyRes.headers['content-type'] || 'audio/mp4',
          'Accept-Ranges': 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Range',
        };
        if (proxyRes.headers['content-length']) {
          headers['Content-Length'] = proxyRes.headers['content-length'];
        }
        if (proxyRes.headers['content-range']) {
          headers['Content-Range'] = proxyRes.headers['content-range'];
        }

        reply.raw.writeHead(proxyRes.statusCode, headers);
        proxyRes.pipe(reply.raw);
        proxyRes.on('end', resolve);
        proxyRes.on('error', reject);
      });

      proxyReq.on('error', (err) => {
        app.log.error('Proxy stream error:', err);
        if (!reply.raw.headersSent) {
          reply.code(502).send({ error: 'Failed to stream audio' });
        }
        resolve();
      });
    });
  } catch (err) {
    app.log.error(err);

    if (err.stderr?.includes('Video unavailable')) {
      return reply.code(404).send({ error: 'Video not available' });
    }
    if (err.stderr?.includes('Private video')) {
      return reply.code(403).send({ error: 'Video is private' });
    }

    return reply.code(500).send({ error: 'Failed to extract audio URL' });
  }
});

const PORT = process.env.PORT || 3001;

try {
  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`Proxy running on http://localhost:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
