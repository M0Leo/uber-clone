-- Persist the routed line string used to calculate the fare so the active-ride
-- map can render it without another routing-provider request.
ALTER TABLE "Ride" ADD COLUMN "routeGeometry" JSONB;
