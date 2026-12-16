import { useLayoutEffect } from "react";
import { placeGuestLabels } from "../../../domain/adminMap/guestLabels.js";

function union(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

function arrange(scene, clip) {
  const nodes = [...scene.querySelectorAll("[data-guest-label]")];
  if (!nodes.length) return;
  const frame = scene.getBoundingClientRect();
  if (!frame.width || !scene.offsetWidth) return;
  // Normalise the current transform even in the middle of camera animation.
  const scale = frame.width / scene.offsetWidth;
  function box(node) {
    const r = node.getBoundingClientRect();
    return { x: (r.left - frame.left) / scale, y: (r.top - frame.top) / scale,
      width: r.width / scale, height: r.height / scale };
  }
  const tables = new Map();
  for (const table of scene.querySelectorAll("[data-table-code]")) {
    const id = table.dataset.tableCode;
    const count = table.querySelector(".shift-count");
    const shape = box(table);
    tables.set(id, { ...(count ? union(shape, box(count)) : shape), id });
  }
  const obstacles = [...tables.values(), ...Array.from(scene.querySelectorAll("[data-label-obstacle]"), box)];
  const camera = Number(scene.parentElement.dataset.labelZoom) || 1;
  const unit = Math.min(2.4, Math.max(.65, 1 / camera));
  const narrow = scene.dataset.layout === "room" && scene.offsetWidth < 500;
  const gap = (narrow ? 5 : 8) * unit;
  // A narrow hall can occupy a fraction of a landscape tablet. Keep the
  // floor artwork clipped, but use the blank space beside it for names.
  const margin = clip ? Math.max(0, (scene.parentElement.parentElement.clientWidth / camera - clip.width) / 2 - gap) : 0;
  const hall = clip && { ...clip, x: clip.x - margin, width: clip.width + 2 * margin };
  // All reads above and below precede the single batch of style writes.
  const guests = nodes.map(node => {
    const group = box(node.parentElement);
    const zone = hall || group;
    const bounds = { x: zone.x + gap, y: zone.y + gap, width: zone.width - 2*gap, height: zone.height - 2*gap };
    const anchors = JSON.parse(node.dataset.tables).map(id => tables.get(String(id))).filter(Boolean);
    const longName = node.querySelector("strong").textContent.length > 21;
    const sizes = [
      ...(longName ? [{ variant: "long", width: 178 * unit, height: 74 * unit }] : []),
      { variant: "full", width: 166 * unit, height: 60 * unit },
      { variant: "slim", width: 126 * unit, height: 58 * unit },
      { variant: "name", width: 108 * unit, height: 40 * unit },
      { variant: "small", width: (narrow ? 68 : 76) * unit, height: 40 * unit },
    ];
    return { id: node.dataset.guestLabel, priority: node.dataset.alert === "true", anchors, sizes, bounds, node, group };
  });
  const result = placeGuestLabels(guests, obstacles, gap);
  for (const { node, id, group } of guests) {
    const slot = result.get(id);
    node.hidden = !slot;
    if (!slot) continue;
    node.dataset.side = slot.side;
    node.dataset.size = slot.variant;
    node.dataset.anchor = slot.tableId;
    node.style.setProperty("--tip", slot.tip / unit + "px");
    node.style.left = slot.x - group.x + "px";
    node.style.top = slot.y - group.y + "px";
    node.style.width = slot.width / unit + "px";
    node.style.height = slot.height / unit + "px";
    node.style.transform = "scale(" + unit + ")";
  }
}

// Camera pan is a transform on the common parent and costs no re-layout.
// Only remeasure after a zoom, layout change, or a new set of visitors.
export function useGuestLabels(ref, reservations, tables, clip, mode, area, moving, ready, alerts) {
  useLayoutEffect(() => {
    const scene = ref.current;
    if (!scene || !ready || moving) return;
    const update = () => arrange(scene, clip);
    update();
    const resize = new ResizeObserver(update);
    resize.observe(scene);
    if (clip) resize.observe(scene.parentElement.parentElement);
    const zoom = new MutationObserver(update);
    zoom.observe(scene.parentElement, { attributes: true, attributeFilter: ["data-label-zoom", "data-compact-tables"] });
    window.addEventListener("resize", update);
    return () => {
      resize.disconnect();
      zoom.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [ref, reservations, tables, clip, mode, area, moving, ready, alerts]);
}
