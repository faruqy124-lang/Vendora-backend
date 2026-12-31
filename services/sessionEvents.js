const User = require("../model/user.model");

const HEARTBEAT_MS = 25_000;
const streamsByUserId = new Map();

const removeStream = (userId, res, heartbeat) => {
  clearInterval(heartbeat);
  const streams = streamsByUserId.get(userId);
  streams?.delete(res);
  if (streams?.size === 0) streamsByUserId.delete(userId);
};

const streamSessionEvents = (req, res) => {
  const userId = String(req.userId);
  let streams = streamsByUserId.get(userId);
  if (!streams) {
    streams = new Set();
    streamsByUserId.set(userId, streams);
  }

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 5000\n: connected\n\n");
  streams.add(res);

  let checkingAccount = false;
  const heartbeat = setInterval(async () => {
    if (checkingAccount || res.writableEnded) return;
    checkingAccount = true;

    try {
      // Shared database check also covers deletion handled by another app instance.
      const accountExists = await User.exists({ _id: userId });
      if (!accountExists) {
        res.write("event: account-deleted\ndata: {}\n\n");
        res.end();
        removeStream(userId, res, heartbeat);
        return;
      }
      res.write(": keep-alive\n\n");
    } catch (error) {
      console.error("Session stream heartbeat failed:", error.message);
    } finally {
      checkingAccount = false;
    }
  }, HEARTBEAT_MS);

  res.on("close", () => removeStream(userId, res, heartbeat));
};

const notifyAccountDeleted = (userId) => {
  const streams = streamsByUserId.get(String(userId));
  if (!streams) return;

  for (const res of streams) {
    try {
      if (!res.writableEnded) {
        res.write("event: account-deleted\ndata: {}\n\n");
        res.end();
      }
    } catch (error) {
      console.error("Account deletion event delivery failed:", error.message);
    }
  }
};

module.exports = { streamSessionEvents, notifyAccountDeleted };
