// Fetches a recipe page for import. Only public web addresses are allowed, checked at the moment of connecting,
// so a link can't be used to reach devices on the network the app runs on.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { gunzipSync, inflateSync, brotliDecompressSync } from 'node:zlib';

const LIMIT = 6 * 1024 * 1024;
const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(net, bits, 'ipv4');

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  // Global unicast only (2000::/3), which leaves out loopback, link-local, private and IPv4-mapped addresses.
  return family === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !/^(2002|2001:0{0,3}):/i.test(address);
}

function lookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    const safe = found.filter((a) => isPublicAddress(a.address));
    if (!safe.length) return done(new Error('That address is not on the public web.'));
    return options.all ? done(null, safe) : done(null, safe[0].address, safe[0].family);
  });
}

function once(url) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, {
      lookup, signal: AbortSignal.timeout(12_000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; meals-for-two recipe import)', accept: 'text/html', 'accept-encoding': 'gzip, deflate, br' },
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size > LIMIT) req.destroy(new Error('That page is too large.')); else chunks.push(c); });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const raw = Buffer.concat(chunks), how = res.headers['content-encoding'], cap = { maxOutputLength: LIMIT * 3 };
          const body = how === 'gzip' ? gunzipSync(raw, cap) : how === 'br' ? brotliDecompressSync(raw, cap) : how === 'deflate' ? inflateSync(raw, cap) : raw;
          resolve({ status: res.statusCode, location: res.headers.location, html: body.toString('utf8') });
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
  });
}

export async function fetchPage(address) {
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!/^https?:$/.test(url.protocol) || url.username || (isIP(host) && !isPublicAddress(host))) throw new Error('That address is not on the public web.');
    const page = await once(url);
    if (page.status >= 300 && page.status < 400 && page.location) { url = new URL(page.location, url); continue; }
    if (page.status !== 200) throw new Error(`The site answered with ${page.status}.`);
    return page.html;
  }
  throw new Error('That link redirects too many times.');
}
