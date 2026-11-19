import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  ensureApprovedVehicle,
  ensureDriverProfile,
  registerOrLogin,
  setDriverOnline,
} from "./api.mjs";
import { positionFor } from "./geo.mjs";

export function statePath(config) {
  return path.join(config.resultsDir, ".state.json");
}

export async function loadState(config) {
  const raw = await readFile(statePath(config), "utf8");
  return JSON.parse(raw);
}

export async function seedIdentities(config, client, metrics) {
  await mkdir(config.resultsDir, { recursive: true });

  const state = {
    createdAt: new Date().toISOString(),
    apiUrl: config.apiUrl,
    drivers: [],
    riders: [],
  };

  for (let index = 0; index < config.drivers; index += 1) {
    const auth = await registerOrLogin(client, config, "DRIVER", index);
    const token = auth.accessToken;

    const profile = await ensureDriverProfile(client, index, token);
    await ensureApprovedVehicle(client, config, index, token);

    const position = positionFor(index, config);
    await setDriverOnline(client, index, token, position.latitude, position.longitude);

    state.drivers.push({
      index,
      id: profile.id,
      userId: auth.user.id,
      email: auth.user.email,
      token,
      position,
    });

    metrics.increment("seed.driver");
    if ((index + 1) % 10 === 0 || index + 1 === config.drivers) {
      console.log(`  seeded ${index + 1}/${config.drivers} drivers`);
    }
  }

  for (let index = 0; index < config.riders; index += 1) {
    const auth = await registerOrLogin(client, config, "RIDER", index);

    state.riders.push({
      index,
      id: auth.user.id,
      email: auth.user.email,
      token: auth.accessToken,
    });

    metrics.increment("seed.rider");
    if ((index + 1) % 10 === 0 || index + 1 === config.riders) {
      console.log(`  seeded ${index + 1}/${config.riders} riders`);
    }
  }

  await writeFile(statePath(config), JSON.stringify(state, null, 2), "utf8");
  return state;
}
