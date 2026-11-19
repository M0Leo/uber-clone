import { ApiError } from "./http.mjs";

function isConflict(error) {
  return error instanceof ApiError && error.status === 409;
}

function emailFor(config, role, index) {
  return `${config.emailPrefix}${role.toLowerCase()}${index}@example.com`;
}

function hashKey(key) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function phoneFor(config, role, index) {
  const digits = hashKey(`${config.emailPrefix}:${role}:${index}`) % 100_000_000;
  return `+2010${String(digits).padStart(8, "0")}`;
}

function plateFor(config, index) {
  const digits = hashKey(`${config.emailPrefix}:plate:${index}`) % 1_000_000;
  return `LT-${String(digits).padStart(6, "0")}`;
}

export async function registerOrLogin(client, config, role, index) {
  const email = emailFor(config, role, index);
  const body = {
    fullName: `Load ${role} ${index}`,
    email,
    phone: phoneFor(config, role, index),
    password: config.password,
    role,
  };

  try {
    const response = await client.request("POST", "/auth/register", {
      body,
      metric: "auth.register",
      label: `register:${role}:${index}`,
    });
    return response.data;
  } catch (error) {
    if (!isConflict(error)) throw error;

    const response = await client.request("POST", "/auth/login", {
      body: { email, password: config.password },
      metric: "auth.login",
      label: `login:${role}:${index}`,
    });
    return response.data;
  }
}

export async function ensureDriverProfile(client, index, token) {
  try {
    const response = await client.request("POST", "/drivers", {
      token,
      body: { licenseNumber: `LOAD-${String(index).padStart(6, "0")}` },
      metric: "driver.profile.create",
      label: `driver-profile:${index}`,
    });
    return response.data;
  } catch (error) {
    if (!isConflict(error)) throw error;

    const response = await client.request("GET", "/drivers/me", {
      token,
      metric: "driver.profile.get",
      label: `driver-profile-get:${index}`,
    });
    return response.data;
  }
}

export async function ensureApprovedVehicle(client, config, index, token) {
  const plateNumber = plateFor(config, index);

  try {
    await client.request("POST", "/drivers/me/vehicle", {
      token,
      body: {
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber,
      },
      metric: "vehicle.create",
      label: `vehicle-create:${index}`,
    });
  } catch (error) {
    if (!isConflict(error)) throw error;
  }

  const response = await client.request("POST", "/drivers/me/vehicle/dev-approve", {
    token,
    metric: "vehicle.approve",
    label: `vehicle-approve:${index}`,
  });
  return response.data;
}

export async function setDriverOnline(client, index, token, latitude, longitude) {
  const response = await client.request("PATCH", "/drivers/me/status", {
    token,
    body: {
      isOnline: true,
      isAvailable: true,
      latitude,
      longitude,
    },
    metric: "driver.online",
    label: `driver-online:${index}`,
  });
  return response.data;
}

export async function updateDriverLocation(client, index, token, latitude, longitude) {
  const response = await client.request("PUT", "/drivers/me/location", {
    token,
    body: { latitude, longitude },
    metric: "location.update",
    label: `location:${index}`,
  });
  return response.data;
}

export async function createRide(client, index, token, config) {
  const response = await client.request("POST", "/rides", {
    token,
    body: {
      pickup: config.pickup,
      dropoff: config.dropoff,
      paymentMethod: "CASH",
    },
    metric: "ride.create",
    label: `ride-create:${index}`,
  });
  return response.data;
}

export async function acceptRide(client, index, token, rideId, expectedFare) {
  const response = await client.request("POST", `/rides/${rideId}/accept`, {
    token,
    body: { expectedFare },
    metric: "ride.accept",
    label: `ride-accept:${rideId}`,
  });
  return response.data;
}

export async function arriveRide(client, index, token, rideId) {
  const response = await client.request("POST", `/rides/${rideId}/arrive`, {
    token,
    metric: "ride.arrive",
    label: `ride-arrive:${rideId}`,
  });
  return response.data;
}

export async function startRide(client, index, token, rideId) {
  const response = await client.request("POST", `/rides/${rideId}/start`, {
    token,
    metric: "ride.start",
    label: `ride-start:${rideId}`,
  });
  return response.data;
}

export async function completeRide(client, index, token, rideId) {
  const response = await client.request("POST", `/rides/${rideId}/complete`, {
    token,
    body: { actualDistance: "5.20", actualDuration: 900 },
    metric: "ride.complete",
    label: `ride-complete:${rideId}`,
  });
  return response.data;
}

export async function declineRide(client, index, token, rideId, reason = "REJECTED") {
  await client.request("POST", `/rides/${rideId}/decline`, {
    token,
    body: { reason },
    metric: "ride.decline",
    label: `ride-decline:${rideId}`,
  });
}

export async function rateRide(client, index, token, rideId, rating = 5) {
  const response = await client.request("POST", `/rides/${rideId}/rating`, {
    token,
    body: { rating },
    metric: "ride.rate",
    label: `ride-rate:${rideId}`,
  });
  return response.data;
}
