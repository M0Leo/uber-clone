// claimOffer: KEYS[1]=status, KEYS[2]=offer, KEYS[3]=geo
// ARGV[1]=statusTtlMs, ARGV[2]=rideId, ARGV[3]=offerTtlMs, ARGV[4]=driverId
export const CLAIM_OFFER_SCRIPT = `
if redis.call("GET", KEYS[1]) ~= "IDLE" then return 0 end
if redis.call("EXISTS", KEYS[2]) == 1 then return 0 end
redis.call("SET", KEYS[1], "OFFERED", "PX", ARGV[1])
redis.call("SET", KEYS[2], ARGV[2], "PX", ARGV[3])
redis.call("ZREM", KEYS[3], ARGV[4])
return 1
`;

// releaseOffer: KEYS[1]=status, KEYS[2]=offer, KEYS[3]=geo
// ARGV[1]=rideId, ARGV[2]=statusTtlMs, ARGV[3]=driverId
// ARGV[4]=fallbackStatus (DB status: IDLE/BUSY/OFFLINE)
// ARGV[5]=longitude, ARGV[6]=latitude
export const RELEASE_OFFER_SCRIPT = `
if redis.call("GET", KEYS[2]) ~= ARGV[1] then return 0 end
redis.call("DEL", KEYS[2])
if redis.call("GET", KEYS[1]) == "OFFERED" then
  if ARGV[4] == "IDLE" then
    redis.call("SET", KEYS[1], "IDLE", "PX", ARGV[2])
    if ARGV[5] ~= "" and ARGV[6] ~= "" then
      redis.call("GEOADD", KEYS[3], ARGV[5], ARGV[6], ARGV[3])
    else
      redis.call("ZREM", KEYS[3], ARGV[3])
    end
  elseif ARGV[4] == "BUSY" then
    redis.call("SET", KEYS[1], "BUSY", "PX", ARGV[2])
    redis.call("ZREM", KEYS[3], ARGV[3])
  else
    redis.call("DEL", KEYS[1])
    redis.call("ZREM", KEYS[3], ARGV[3])
  end
end
return 1
`;

// acceptOffer: KEYS[1]=status, KEYS[2]=offer, KEYS[3]=geo
// ARGV[1]=rideId, ARGV[2]=statusTtlMs, ARGV[3]=driverId
export const ACCEPT_OFFER_SCRIPT = `
if redis.call("GET", KEYS[2]) == ARGV[1] then
  redis.call("DEL", KEYS[2])
end
redis.call("SET", KEYS[1], "BUSY", "PX", ARGV[2])
redis.call("ZREM", KEYS[3], ARGV[3])
return 1
`;

// heartbeat: KEYS[1]=status; ARGV[1]=statusTtlMs, ARGV[2]=fallbackStatus
export const HEARTBEAT_SCRIPT = `
local current = redis.call("GET", KEYS[1])
if current then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  return current
end
if ARGV[2] ~= "OFFLINE" then
  redis.call("SET", KEYS[1], ARGV[2], "PX", ARGV[1])
  return ARGV[2]
end
return nil
`;
