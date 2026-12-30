import { API_BASE_URL } from "../../config/api";
import { getActiveLayoutTables } from "../../domain/reservations/layoutTables";

export async function readRoomPlan(signal) {
  const response = await fetch(`${API_BASE_URL}/api/floor-plan`, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Cannot load restaurant plan");
  const plan = await response.json();
  if (!Array.isArray(plan.tables) || !Array.isArray(plan.zones)) throw new Error("Invalid restaurant plan");
  return Object.fromEntries(["indoor", "garden", "openTerrace"].map(area => [
    area, plan.zones.some(zone => zone.id === area && zone.isActive !== false)
      ? getActiveLayoutTables(plan.tables, area) : [],
  ]));
}

export function unchangedTable(tables, selected) {
  return tables.some(t => t.id === selected.id && t.seats === selected.seats &&
    t.x === selected.x && t.y === selected.y);
}
