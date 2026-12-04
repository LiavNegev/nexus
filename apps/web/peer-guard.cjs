// Preloaded into the web process (NODE_OPTIONS=--require, see docker/Dockerfile) - ADR-023.
//
// Next's standalone server keeps an X-Forwarded-For sent by the client and only fills it in when it
// is missing, so the app cannot tell the real TCP peer from a forged header. This file writes the
// socket's remote address into `x-nexus-peer` on every incoming request, replacing whatever the
// client sent, so packages/core/src/client-ip.ts has one value it can trust.
"use strict";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a CommonJS preload
const http = require("node:http");

const PEER_HEADER = "x-nexus-peer";
const originalEmit = http.Server.prototype.emit;

http.Server.prototype.emit = function emit(event, ...args) {
  if (event === "request") {
    const req = args[0];
    const peer = req && req.socket && req.socket.remoteAddress;
    if (req && req.headers) {
      if (peer) req.headers[PEER_HEADER] = peer;
      else delete req.headers[PEER_HEADER];
    }
  }
  return originalEmit.call(this, event, ...args);
};
