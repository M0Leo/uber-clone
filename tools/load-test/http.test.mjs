import assert from "node:assert/strict";
import { test } from "node:test";

import { socketOptions } from "./http.mjs";

test("socketOptions authenticates with the supplied token", () => {
  const options = socketOptions({ token: "token-1" });

  assert.deepEqual(options.auth, { token: "token-1" });
  assert.deepEqual(options.transports, ["websocket", "polling"]);
});
